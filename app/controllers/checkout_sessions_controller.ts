import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import Order from '#models/order'
import Vendor from '#models/vendor'
import { eligibilityProblems } from '#services/manual_quote_service'
import type Project from '#models/project'
import Quote from '#models/quote'
import OrderTransformer from '#transformers/order_transformer'
import { payValidator } from '#validators/checkout'
import { resolveProjectAsAdminVendorOrOwner } from '#services/project_grant_service'
import { attachLeadCustomer } from '#services/lead_customer_service'
import { createPayPalOrder } from '#services/payment_gateway_service'
import {
  authorizeCheckoutSession,
  createCheckoutSession,
  CheckoutSessionNotActiveError,
  isManualQuote,
  PaymentAuthorizationFailedError,
  QuoteNotAcceptedError,
  SelfDealingError,
} from '#services/checkout_service'
import {
  AccountSuspendedError,
  actingCustomer,
  isCustomerSuspended,
  isSameParty,
} from '#services/identity_service'
import { isLatestInLineage } from '#services/quote_generation_service'

const QUOTE_CHANGED = 'Your quote changed. Review the latest price before paying.'

export default class CheckoutSessionsController {
  /**
   * One-call checkout for an accepted quote: finds or opens its checkout
   * session, authorizes payment (a hold, never a charge) and creates the
   * Order, all in a single request. The session still exists underneath (its
   * expiry drives the hold release, and a declined attempt fails it so the
   * next call opens a fresh one); the frontend just never has to handle it.
   * Public: instant-quote customers are anonymous and authorize with their
   * project grant, same as the rest of this flow.
   *
   * A card needing 3D Secure gets 202 `{ status: 'requires_action',
   * clientSecret }` instead of an order: the frontend completes it with
   * Stripe.js (`handleNextAction`) and calls pay again with the same body,
   * which resumes the same attempt (see authorizeCheckoutSession).
   *
   * Idempotent per quote: once an order exists for the quote it is returned
   * as-is, so a retry can never authorize the card a second time - even after
   * capture has completed the original session.
   */
  async pay(ctx: HttpContext) {
    const { request, response, serialize } = ctx
    const { provider, providerToken, email } = await request.validateUsing(payValidator)

    const found = await this.findProjectQuote(ctx)
    if ('error' in found) {
      return response.notFound({ error: found.error })
    }
    const { project, quote } = found

    const existingOrder = await Order.findBy('quoteId', quote.id)
    if (existingOrder) {
      return await serialize(OrderTransformer.transform(await this.loadForResponse(existingOrder)))
    }

    // An accepted revision the customer has since reopened and changed is no
    // longer the offer - paying it from a stale tab would charge the old total.
    if (!isManualQuote(quote) && !(await isLatestInLineage(quote))) {
      return response.conflict({ error: QUOTE_CHANGED })
    }

    if (await isCustomerSuspended(project.customerId)) {
      return response.forbidden({
        error: new AccountSuspendedError().message,
        code: 'account_suspended',
      })
    }

    if (isManualQuote(quote)) {
      const refusal = await this.manualPayRefusal(ctx, project, quote)
      if (refusal) return this.sendRefusal(response, refusal)
    }

    // Only a quote an admin or vendor configured on a guest's behalf can still lack a
    // customer here - configure requires a guest's email.
    if (!project.customerId) {
      if (!email) {
        return response.unprocessableEntity({
          error:
            'An email address is required to check out (no account or lead-capture email on file yet)',
        })
      }
      await attachLeadCustomer(project, email)
    }

    try {
      const checkoutSession = await createCheckoutSession(project.id, quote, project.customerId)
      const result = await authorizeCheckoutSession(checkoutSession, quote, provider, providerToken)
      if (result.status === 'requires_action') {
        response.status(202)
        return await serialize({ status: result.status, clientSecret: result.clientSecret })
      }
      return await serialize(OrderTransformer.transform(await this.loadForResponse(result.order)))
    } catch (error) {
      if (
        error instanceof QuoteNotAcceptedError ||
        error instanceof PaymentAuthorizationFailedError
      ) {
        return response.unprocessableEntity({ error: error.message })
      }
      if (error instanceof CheckoutSessionNotActiveError || error instanceof SelfDealingError) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
  }

  /**
   * Creates the PayPal order for an accepted quote - called by the frontend's
   * PayPal Buttons `createOrder` callback, so the amount comes from the quote
   * on the server, never from the browser. After the customer approves it in
   * PayPal, the frontend calls pay with `{ provider: 'paypal', providerToken:
   * orderId }`, and pay re-checks the order against the quote before
   * authorizing. Public, same access as pay.
   */
  async paypalOrder(ctx: HttpContext) {
    const { response, serialize } = ctx

    const found = await this.findProjectQuote(ctx)
    if ('error' in found) {
      return response.notFound({ error: found.error })
    }
    const { project, quote } = found

    // Checked before the status: a reopened revision is no longer accepted,
    // and "your quote changed" is what the customer needs to hear.
    if (!isManualQuote(quote) && !(await isLatestInLineage(quote))) {
      return response.conflict({ error: QUOTE_CHANGED })
    }

    if (await isCustomerSuspended(project.customerId)) {
      return response.forbidden({
        error: new AccountSuspendedError().message,
        code: 'account_suspended',
      })
    }

    if (isManualQuote(quote)) {
      const refusal = await this.manualPayRefusal(ctx, project, quote)
      if (refusal) return this.sendRefusal(response, refusal)
    } else if (quote.status !== 'accepted') {
      return response.unprocessableEntity({
        error: `Quote ${quote.uuid} must be accepted before checkout`,
      })
    }

    const orderId = await createPayPalOrder({ amount: quote.total, quoteUuid: quote.uuid })
    return await serialize({ orderId })
  }

  /** The project (grant/customer/admin/vendor access) and one of its quotes, by route params. */
  private async findProjectQuote(
    ctx: HttpContext
  ): Promise<{ project: Project; quote: Quote } | { error: string }> {
    const { params } = ctx
    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return { error: 'Project not found' }
    }

    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .first()
    if (!quote) {
      return { error: 'Quote not found' }
    }
    return { project, quote }
  }

  /**
   * Why a manufacturer's custom quote can't be paid right now, or null when
   * it can. Only its own customer pays, only while it's sent and unexpired,
   * only once it's configured (address + tax), and only while the vendor can
   * still take orders - all checked before any card is touched, so a refusal
   * never charges anything.
   */
  private async manualPayRefusal(
    ctx: HttpContext,
    project: Project,
    quote: Quote
  ): Promise<{ status: 403 | 409 | 422; error: string } | null> {
    // Acting as a customer (a user who is also a vendor can't pay from
    // their vendor role), and the project's own customer.
    const customer = await actingCustomer(ctx)
    if (!customer || customer.id !== project.customerId) {
      return { status: 403, error: 'Only the customer can pay for this quote' }
    }
    if (quote.status !== 'sent' || (quote.expiresAt && quote.expiresAt <= DateTime.now())) {
      return {
        status: 409,
        error: 'This quote is no longer open - ask the manufacturer for a new one.',
      }
    }
    if (!quote.addressId || !quote.stripeTaxCalculationId) {
      return { status: 422, error: 'Add your shipping address to the quote before paying.' }
    }
    const vendor = await Vendor.find(quote.vendorId!)
    if (!vendor || eligibilityProblems(vendor).length > 0) {
      return {
        status: 409,
        error: "This manufacturer can't take orders right now - nothing was charged.",
      }
    }
    // Nobody pays themselves (identity_service.ts#isSameParty) - also checked
    // in createCheckoutSession and again before the order is created.
    if (await isSameParty({ customerId: project.customerId, vendor })) {
      return { status: 409, error: new SelfDealingError().message }
    }
    return null
  }

  private sendRefusal(
    response: HttpContext['response'],
    refusal: { status: 403 | 409 | 422; error: string }
  ) {
    const body = { error: refusal.error }
    if (refusal.status === 403) return response.forbidden(body)
    if (refusal.status === 409) return response.conflict(body)
    return response.unprocessableEntity(body)
  }

  private async loadForResponse(order: Order): Promise<Order> {
    await order.load('items')
    await order.load('address')
    return order
  }
}

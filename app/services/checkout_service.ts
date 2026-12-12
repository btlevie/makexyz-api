/**
 * Checkout: authorizing payment against an accepted quote, creating the
 * resulting Order, and capturing (triggered by vendor acceptance - see
 * order_acceptance_service). Releasing an expired, never-accepted
 * authorization is a separate, later piece of this same flow - see
 * checkout_expiration_service.
 *
 * Manual quotes (written by a vendor - docs/plans/manual_quotes.md, section
 * 5) are paid while `sent`: paying is the acceptance. The order is created
 * already `accepted` by that vendor, with its payout, and captured right
 * away - no routing, no open pool. A capture that fails is retried by
 * CaptureManualOrders.
 */
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import Address from '#models/address'
import CheckoutSession from '#models/checkout_session'
import Order from '#models/order'
import Payment from '#models/payment'
import Quote from '#models/quote'
import {
  getPaymentGateway,
  PaymentGatewayError,
  type AuthorizeResult,
  type PaymentProviderName,
} from '#services/payment_gateway_service'
import { generateOrderNumber } from '#services/order_number_service'
import { getTaxCalculator } from '#services/tax_calculator_service'
import { routeNewOrder } from '#services/order_routing_service'
import Conversation from '#models/conversation'
import OrderStatusHistory from '#models/order_status_history'
import Project from '#models/project'
import Vendor from '#models/vendor'
import { computeManualPayoutBreakdown } from '#services/payout_calculation_service'
import { createPayoutForAcceptedOrder } from '#services/vendor_payout_service'
import { postSystemMessage } from '#services/message_service'
import { isLatestInLineage } from '#services/quote_generation_service'
import { isSamePartyById } from '#services/identity_service'

/**
 * How long a checkout session waits for a vendor to accept before releasing
 * the payment hold - provisional, needs confirmation (see the plan's "Open
 * items requiring sign-off"). Kept comfortably under Stripe's (~7 day) and
 * PayPal's (~29 day) own authorization-hold expiry windows.
 */
export const CHECKOUT_SESSION_EXPIRY_HOURS = 120

export class QuoteNotAcceptedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QuoteNotAcceptedError'
  }
}

export class CheckoutSessionNotActiveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CheckoutSessionNotActiveError'
  }
}

export class PaymentAuthorizationFailedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaymentAuthorizationFailedError'
  }
}

/** A vendor-written quote (manual project) - paid while `sent`; paying accepts it. */
export function isManualQuote(quote: Pick<Quote, 'vendorId'>): boolean {
  return quote.vendorId !== null
}

/** Whether a quote can be paid for now: an accepted instant quote, or a sent manual one. */
export function isPayable(quote: Pick<Quote, 'vendorId' | 'status'>): boolean {
  return isManualQuote(quote) ? quote.status === 'sent' : quote.status === 'accepted'
}

/** The manual quote changed (superseded, expired, declined) between checkout and authorization. */
class ManualQuoteNoLongerOpenError extends Error {}

/**
 * The paying customer and the manual quote's vendor are the same person
 * (identity_service.ts#isSameParty) - nobody pays themselves. Refused before
 * any provider call; if it's ever caught after authorization, the hold is
 * released.
 */
export class SelfDealingError extends Error {
  constructor(message = "You can't pay for a quote from your own vendor account") {
    super(message)
    this.name = 'SelfDealingError'
  }
}

/** Throws SelfDealingError when a manual quote's vendor belongs to the paying customer. */
async function assertNotSelfDealing(
  quote: Quote,
  customerId: number | null,
  trx?: TransactionClientContract
) {
  if (!isManualQuote(quote)) return
  if (await isSamePartyById({ customerId, vendorId: quote.vendorId }, trx)) {
    throw new SelfDealingError()
  }
}

/** Order statuses that mean nothing was committed - they don't stop a quote reopening. */
const UNCOMMITTED_ORDER_STATUSES: Order['status'][] = ['cancelled', 'refunded', 'rejected']

/** The quote can't go back to draft (manual quote, stale revision, wrong status). */
export class QuoteNotReopenableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QuoteNotReopenableError'
  }
}

/** Payment is authorized (or still settling at the provider) - the quote is final. */
export class PaymentAlreadyAuthorizedError extends Error {
  constructor(message = 'Payment has already been authorized for this order') {
    super(message)
    this.name = 'PaymentAlreadyAuthorizedError'
  }
}

/**
 * Takes back "Continue to payment": an accepted instant quote that nobody has
 * paid for yet becomes editable again, as a new `draft` revision in the same
 * lineage carrying everything the accepted one had (lines, address, shipping,
 * lead time, tax). The accepted revision is retired as `rejected` /
 * `superseded` (pointing at the new draft), so it no longer locks the parts
 * and can't be paid.
 *
 * Accepting is the customer's intent to pay; the commitment is the payment
 * authorization. So reopening is refused once the project has an Order (an
 * authorized hold), and a pay attempt still waiting on 3D Secure - no money
 * held - is abandoned at the provider and its session failed first. If the
 * provider won't cancel it (it may be completing right now), reopening is
 * refused rather than risk an authorization nobody can see.
 *
 * Returns a `draft` quote unchanged, so repeating the call is harmless.
 */
export async function reopenQuote(project: Project, quote: Quote): Promise<Quote> {
  if (isManualQuote(quote)) {
    throw new QuoteNotReopenableError('A custom quote from a manufacturer can’t be reopened')
  }
  if (quote.status === 'draft') {
    return quote
  }
  if (quote.status !== 'accepted') {
    throw new QuoteNotReopenableError(
      `Quote ${quote.uuid} is ${quote.status} and can’t be reopened`
    )
  }
  if (!(await isLatestInLineage(quote))) {
    throw new QuoteNotReopenableError(
      `Quote ${quote.uuid} (revision ${quote.revision}) is no longer the latest revision for this project`
    )
  }
  await assertNoCommittedOrder(project)

  const sessions = await CheckoutSession.query()
    .where('quoteId', quote.id)
    .where('status', 'active')
  for (const session of sessions) {
    const payments = await Payment.query().where('checkoutSessionId', session.id)
    if (
      payments.some((payment) => payment.status === 'authorized' || payment.status === 'captured')
    ) {
      throw new PaymentAlreadyAuthorizedError()
    }
    const pending = payments.find((payment) => payment.status === 'pending') ?? null
    if (pending) {
      try {
        await getPaymentGateway(pending.provider as PaymentProviderName).cancel(
          pending.transactionId!
        )
      } catch (error) {
        logger.warn(
          { quoteUuid: quote.uuid, error: String(error) },
          'Could not cancel a pending payment while reopening a quote'
        )
        throw new PaymentAlreadyAuthorizedError(
          'Your payment is still being processed. Wait a moment, then try again.'
        )
      }
    }
    await failAttempt(session, pending)
  }

  // Loaded before the transaction: queries outside it would wait on its connection.
  await quote.load('items')

  return db.transaction(async (trx) => {
    await Project.query({ client: trx }).where('id', project.id).forUpdate().first()
    // Re-checked under the lock: pay may have finished in between.
    await assertNoCommittedOrder(project, trx)

    const reopened = await Quote.create(
      {
        uuid: string.uuid(),
        projectId: project.id,
        createdById: quote.createdById,
        originQuoteId: quote.originQuoteId ?? quote.id,
        revision: quote.revision + 1,
        subtotal: quote.subtotal,
        tax: quote.tax,
        total: quote.total,
        status: 'draft',
        reviewReason: null,
        generatedBy: quote.generatedBy,
        destinationCountry: quote.destinationCountry,
        shippingMethod: quote.shippingMethod,
        shippingFeeAmount: quote.shippingFeeAmount,
        productionTimeBusinessDays: quote.productionTimeBusinessDays,
        productionTimeFeeAmount: quote.productionTimeFeeAmount,
        stripeTaxCalculationId: quote.stripeTaxCalculationId,
        addressId: quote.addressId ?? null,
      },
      { client: trx }
    )
    await reopened.related('items').createMany(
      quote.items.map((item) => ({
        projectFileId: item.projectFileId,
        itemType: item.itemType,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total,
        pricingConfigId: item.pricingConfigId,
        pricingSnapshot: item.pricingSnapshot,
      }))
    )

    // The accepted revision is no longer the offer: retire it the way a
    // replaced manual quote is retired, so nothing treats it as live -
    // findTechnologyLock would otherwise still see an accepted quote holding
    // every part, and pay could still find it.
    quote.useTransaction(trx)
    quote.merge({
      status: 'rejected',
      rejectionReason: 'superseded',
      rejectedAt: DateTime.now(),
      supersededByQuoteId: reopened.id,
    })
    await quote.save()

    return reopened
  })
}

async function assertNoCommittedOrder(project: Project, trx?: TransactionClientContract) {
  const order = await Order.query(trx ? { client: trx } : {})
    .where('projectId', project.id)
    .whereNotIn('status', UNCOMMITTED_ORDER_STATUSES)
    .first()
  if (order) {
    throw new PaymentAlreadyAuthorizedError()
  }
}

/**
 * Finds or creates the active checkout session for a quote - idempotent, so a
 * retried/duplicate create request never authorizes payment twice against the
 * same quote (a session is only ever created once per quote while active).
 */
export async function createCheckoutSession(
  projectId: number,
  quote: Quote,
  customerId: number | null
): Promise<CheckoutSession> {
  if (!isPayable(quote)) {
    throw new QuoteNotAcceptedError(
      isManualQuote(quote)
        ? `Quote ${quote.uuid} is no longer open`
        : `Quote ${quote.uuid} must be accepted before checkout`
    )
  }
  // Before any session exists, and so before any payment provider call.
  await assertNotSelfDealing(quote, customerId)

  const existing = await CheckoutSession.query()
    .where('quoteId', quote.id)
    .where('status', 'active')
    .first()
  if (existing) {
    return existing
  }

  return CheckoutSession.create({
    uuid: string.uuid(),
    quoteId: quote.id,
    projectId,
    customerId,
    status: 'active',
    expiresAt: DateTime.now().plus({ hours: CHECKOUT_SESSION_EXPIRY_HOURS }),
  })
}

/**
 * What a checkout attempt produced: an authorized hold and its Order, or a
 * card that needs the customer to complete 3D Secure first (see
 * stripe_payment_gateway.ts) - the frontend hands `clientSecret` to Stripe.js
 * and then calls pay again, which resumes this same attempt.
 */
export type CheckoutAuthorization =
  | { status: 'authorized'; payment: Payment; order: Order }
  | { status: 'requires_action'; clientSecret: string }

/**
 * Authorizes payment (a hold, never a charge) against the checkout session's
 * quote, then creates the Order vendors will see - QuoteItems copied into
 * OrderItems as immutable snapshots, same pattern as everywhere else in this
 * codebase that snapshots a quote into an order-shaped record. The checkout
 * session is deliberately left `active`, not `completed` - the transaction
 * isn't done until a vendor accepts and payment is captured.
 *
 * If the card needs 3D Secure, records a `pending` Payment for the provider's
 * transaction and returns `requires_action` with no order. Calling this again
 * on the same session re-reads that transaction (gateway retrieve) instead of
 * authorizing a second time, and finishes the order once it's authorized.
 *
 * On a gateway failure (decline, failed verification, amount mismatch), marks
 * the session - and any pending Payment - `failed` and rethrows
 * PaymentAuthorizationFailedError; no order is created, and the customer can
 * start a new checkout session.
 */
export async function authorizeCheckoutSession(
  checkoutSession: CheckoutSession,
  quote: Quote,
  provider: PaymentProviderName,
  providerToken?: string
): Promise<CheckoutAuthorization> {
  if (checkoutSession.status !== 'active') {
    throw new CheckoutSessionNotActiveError(
      `Checkout session ${checkoutSession.uuid} is ${checkoutSession.status}, not active`
    )
  }

  // A session stays 'active' on success (see below), so that alone can't
  // prevent calling this twice - an existing authorized Payment is what makes
  // a retry idempotent instead of authorizing (and ordering) a second time.
  // A pending one is an attempt still awaiting 3D Secure, resumed below.
  const existingPayment = await Payment.query()
    .where('checkoutSessionId', checkoutSession.id)
    .first()
  if (existingPayment && existingPayment.status !== 'pending') {
    const existingOrder = await Order.findByOrFail('quoteId', quote.id)
    return { status: 'authorized', payment: existingPayment, order: existingOrder }
  }

  let result: AuthorizeResult
  try {
    result = existingPayment
      ? await getPaymentGateway(existingPayment.provider as PaymentProviderName).retrieve(
          existingPayment.transactionId!,
          { expectedAmount: quote.total }
        )
      : await getPaymentGateway(provider).authorize({
          expectedAmount: quote.total,
          quoteUuid: quote.uuid,
          metadata: { checkoutSessionUuid: checkoutSession.uuid },
          providerToken,
        })
  } catch (error) {
    await failAttempt(checkoutSession, existingPayment)

    if (error instanceof PaymentGatewayError) {
      throw new PaymentAuthorizationFailedError(error.message)
    }
    throw error
  }

  if (result.status === 'requires_action') {
    if (!existingPayment) {
      await Payment.create({
        checkoutSessionId: checkoutSession.id,
        provider,
        transactionId: result.transactionId,
        amount: quote.total,
        status: 'pending',
        providerFee: '0.00',
        netAmount: quote.total,
      })
    }
    return { status: 'requires_action', clientSecret: result.clientSecret }
  }

  if (isManualQuote(quote)) {
    try {
      const { payment, order } = await finalizeManualAuthorization(
        checkoutSession,
        quote,
        provider,
        result.transactionId,
        existingPayment
      )
      return { status: 'authorized', payment, order }
    } catch (error) {
      if (
        !(error instanceof ManualQuoteNoLongerOpenError) &&
        !(error instanceof SelfDealingError)
      ) {
        throw error
      }
      // The vendor replaced (or the clock expired) the quote while the
      // customer was paying - or the payer is the vendor themselves: release
      // the hold rather than charge for an offer that can't stand.
      await getPaymentGateway(provider)
        .cancel(result.transactionId)
        .catch((cancelError) => {
          logger.error(
            { quoteUuid: quote.uuid, error: String(cancelError) },
            'Failed to release the hold on a manual quote that closed during checkout'
          )
        })
      await failAttempt(checkoutSession, existingPayment)
      if (error instanceof SelfDealingError) throw error
      throw new PaymentAuthorizationFailedError(
        'This quote changed while you were paying - nothing was charged. Please review the latest quote.'
      )
    }
  }

  const { payment, order } = await finalizeAuthorization(
    checkoutSession,
    quote,
    provider,
    result.transactionId,
    existingPayment
  )
  return { status: 'authorized', payment, order }
}

/** A failed attempt fails its session (and any pending Payment) - the next checkout starts fresh. */
async function failAttempt(checkoutSession: CheckoutSession, pendingPayment: Payment | null) {
  const now = DateTime.now()
  checkoutSession.status = 'failed'
  checkoutSession.failedAt = now
  await checkoutSession.save()

  if (pendingPayment) {
    pendingPayment.status = 'failed'
    pendingPayment.failedAt = now
    await pendingPayment.save()
  }
}

/**
 * Records the authorized hold (a new Payment, or the pending one flipping to
 * authorized) and creates the Order, then routes it.
 */
async function finalizeAuthorization(
  checkoutSession: CheckoutSession,
  quote: Quote,
  provider: PaymentProviderName,
  transactionId: string,
  pendingPayment: Payment | null
): Promise<{ payment: Payment; order: Order }> {
  await quote.load('items')

  return db
    .transaction(async (trx) => {
      let payment: Payment
      if (pendingPayment) {
        pendingPayment.useTransaction(trx)
        pendingPayment.merge({ status: 'authorized', authorizedAt: DateTime.now() })
        await pendingPayment.save()
        payment = pendingPayment
      } else {
        payment = await Payment.create(
          {
            checkoutSessionId: checkoutSession.id,
            provider,
            transactionId,
            amount: quote.total,
            status: 'authorized',
            authorizedAt: DateTime.now(),
            // Not known until capture (see captureCheckoutSession below).
            // Net defaults to the full amount since no fee has been taken yet.
            providerFee: '0.00',
            netAmount: quote.total,
          },
          { client: trx }
        )
      }

      // Backfill the quote's address to the now-guaranteed-resolved customer -
      // it may have been created unowned (customerId: null) at configure
      // time, for a project that had no Customer yet. Safe/idempotent for an
      // existing saved address too (already owned by this same customer).
      await Address.query({ client: trx })
        .where('id', quote.addressId!)
        .update({ customer_id: checkoutSession.customerId })

      const order = await Order.create(
        {
          uuid: string.uuid(),
          quoteId: quote.id,
          customerId: checkoutSession.customerId,
          projectId: checkoutSession.projectId,
          orderNumber: await generateOrderNumber(trx),
          subtotal: quote.subtotal,
          tax: quote.tax,
          total: quote.total,
          status: 'open',
          shippingMethod: quote.shippingMethod,
          shippingFeeAmount: quote.shippingFeeAmount,
          productionTimeBusinessDays: quote.productionTimeBusinessDays,
          productionTimeFeeAmount: quote.productionTimeFeeAmount,
          addressId: quote.addressId!,
        },
        { client: trx }
      )

      await order.related('items').createMany(orderItemsFrom(quote))

      return { payment, order }
    })
    .then(async (result) => {
      // Best-effort, after the transaction commits: routing is a separate
      // concern from "was payment authorized and the order created" - a
      // missing/invalid routing config must not undo an already-successful
      // authorization. An unrouted order is a recoverable, visible problem
      // (routingStage stays null); silently failing the whole request with
      // money already held is not.
      try {
        await routeNewOrder(result.order)
      } catch (error) {
        logger.error(
          { orderUuid: result.order.uuid, error: String(error) },
          'Failed to route a newly-created order'
        )
      }
      return result
    })
}

/** Quote lines as immutable order lines - line_kind travels, so a payout can be computed from the order alone. */
function orderItemsFrom(quote: Quote) {
  return quote.items.map((item) => ({
    projectFileId: item.projectFileId,
    itemType: item.itemType,
    lineKind: item.lineKind,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    total: item.total,
  }))
}

/**
 * A manual quote's authorized hold: in one transaction the quote becomes
 * `accepted`, the order is created already `accepted` by the quote's vendor
 * (no routing), its status history and vendor payout are written, and the
 * project is `ordered`. The quote row is locked and re-checked, so a quote
 * the vendor superseded (or that expired) mid-checkout is refused with
 * ManualQuoteNoLongerOpenError - the caller releases the hold. After commit:
 * capture (retried by CaptureManualOrders if it fails) and the thread note.
 */
async function finalizeManualAuthorization(
  checkoutSession: CheckoutSession,
  quote: Quote,
  provider: PaymentProviderName,
  transactionId: string,
  pendingPayment: Payment | null
): Promise<{ payment: Payment; order: Order }> {
  await quote.load('items')
  const vendor = await Vendor.findOrFail(quote.vendorId!)

  const result = await db.transaction(async (trx) => {
    const locked = await Quote.query({ client: trx })
      .where('id', quote.id)
      .forUpdate()
      .firstOrFail()
    if (locked.status !== 'sent' || (locked.expiresAt && locked.expiresAt <= DateTime.now())) {
      throw new ManualQuoteNoLongerOpenError()
    }
    // Backstop for createCheckoutSession's check: the order created below is
    // already accepted by the quote's vendor, so this is the last gate before
    // a same-party order exists. The caller releases the hold.
    await assertNotSelfDealing(locked, checkoutSession.customerId, trx)
    const now = DateTime.now()

    let payment: Payment
    if (pendingPayment) {
      pendingPayment.useTransaction(trx)
      pendingPayment.merge({ status: 'authorized', authorizedAt: now })
      await pendingPayment.save()
      payment = pendingPayment
    } else {
      payment = await Payment.create(
        {
          checkoutSessionId: checkoutSession.id,
          provider,
          transactionId,
          amount: quote.total,
          status: 'authorized',
          authorizedAt: now,
          providerFee: '0.00',
          netAmount: quote.total,
        },
        { client: trx }
      )
    }

    quote.useTransaction(trx)
    quote.status = 'accepted'
    await quote.save()

    const order = await Order.create(
      {
        uuid: string.uuid(),
        quoteId: quote.id,
        customerId: checkoutSession.customerId,
        projectId: checkoutSession.projectId,
        vendorId: vendor.id,
        orderNumber: await generateOrderNumber(trx),
        subtotal: quote.subtotal,
        tax: quote.tax,
        total: quote.total,
        // Paying accepted it: no routing stage, no open pool.
        status: 'accepted',
        routingStage: null,
        shippingMethod: null,
        shippingFeeAmount: quote.shippingFeeAmount,
        productionTimeBusinessDays: null,
        productionTimeFeeAmount: null,
        addressId: quote.addressId!,
      },
      { client: trx }
    )
    await order.related('items').createMany(orderItemsFrom(quote))
    await OrderStatusHistory.create(
      { orderId: order.id, oldStatus: 'open', newStatus: 'accepted', changedById: null },
      { client: trx }
    )

    const breakdown = await computeManualPayoutBreakdown(order, trx)
    await createPayoutForAcceptedOrder(order, vendor, breakdown, trx)

    await Project.query({ client: trx })
      .where('id', checkoutSession.projectId!)
      .update({ status: 'ordered', updated_at: now.toSQL() })

    return { payment, order }
  })

  try {
    await captureCheckoutSession(result.order)
  } catch (error) {
    // The order stands - payment was authorized. CaptureManualOrders retries.
    logger.error(
      { orderUuid: result.order.uuid, error: String(error) },
      'Capture failed for a manual order; it will be retried'
    )
  }
  await attachOrderToInquiry(result.order, quote)
  return result
}

/**
 * Points the inquiry thread at the new order (so moderation sees the order's
 * status and the thread stays open while it's live), reopens it if it had
 * idled, and posts a note. Best effort - the order is paid whatever happens.
 */
async function attachOrderToInquiry(order: Order, quote: Quote) {
  try {
    const project = await Project.find(order.projectId!)
    if (!project?.conversationId) return
    const conversation = await Conversation.findOrFail(project.conversationId)
    const reopen = conversation.status === 'read_only' && conversation.closedReason === 'idle'
    conversation.merge({
      orderId: order.id,
      ...(reopen ? { status: 'open' as const, closedReason: null, readOnlyAt: null } : {}),
    })
    await conversation.save()
    await postSystemMessage(
      conversation,
      `The customer paid for quote #${quote.revision}. Order ${order.orderNumber} is now with the manufacturer.`,
      { kind: 'quote_ref', type: 'quote', id: quote.id, uuid: quote.uuid }
    )
  } catch (error) {
    logger.error(
      { orderUuid: order.uuid, error: String(error) },
      'Failed to link a manual order to its inquiry thread'
    )
  }
}

/**
 * Hourly: captures manual orders whose payment is still only authorized (a
 * capture that failed at checkout). Safe to repeat - captureCheckoutSession
 * locks the payment and only moves an `authorized` one.
 */
export async function captureManualOrders(): Promise<{ captured: number; failed: number }> {
  const orders = await Order.query()
    .where('status', 'accepted')
    .whereHas('quote', (query) => query.whereNotNull('vendorId'))
    .whereExists((query) =>
      query
        .from('checkout_sessions')
        .join('payments', 'payments.checkout_session_id', 'checkout_sessions.id')
        .whereRaw('checkout_sessions.quote_id = orders.quote_id')
        .where('payments.status', 'authorized')
    )
  let captured = 0
  let failed = 0
  for (const order of orders) {
    try {
      await captureCheckoutSession(order)
      captured++
    } catch (error) {
      failed++
      logger.warn(
        { orderUuid: order.uuid, error: String(error) },
        'Manual order capture retry failed'
      )
    }
  }
  return { captured, failed }
}

export class OrderNotCapturableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OrderNotCapturableError'
  }
}

/**
 * Captures the held payment - the point where money actually moves - and
 * finalizes the Stripe Tax transaction, only now that the payment has
 * actually run (per the correction driving this design: tax isn't finalized
 * merely because it was authorized). Called from vendor acceptance
 * (acceptOrder), after the order has already been atomically flipped to
 * 'accepted' - never directly.
 *
 * Locks the payment row and re-checks its status before capturing. The
 * order's own status is NOT the guard here - by the time this runs, the order
 * is expected to already be 'accepted' (that atomic transition is what
 * prevented two vendors, or a vendor and the expiration job, from both
 * winning). The payment's status is what protects this specific step: it can
 * only ever move from 'authorized' once, so a retry or a concurrent
 * expiration-release attempt on the same payment finds it already
 * captured/cancelled and backs off instead of acting twice.
 */
export async function captureCheckoutSession(order: Order): Promise<Payment> {
  return db.transaction(async (trx) => {
    const checkoutSession = await CheckoutSession.query({ client: trx })
      .where('quoteId', order.quoteId!)
      .firstOrFail()
    const payment = await Payment.query({ client: trx })
      .where('checkoutSessionId', checkoutSession.id)
      .forUpdate()
      .firstOrFail()
    if (payment.status !== 'authorized') {
      throw new OrderNotCapturableError(
        `Payment for order ${order.uuid} is ${payment.status}, not authorized - it may have already been captured or released`
      )
    }
    // Scoped to this transaction, same as every other query here - a plain
    // (untransacted) query would try to acquire a second connection from a
    // pool the open transaction may be holding exclusively (SQLite's
    // single-connection pool in tests), deadlocking against itself.
    const quote = await Quote.query({ client: trx }).where('id', order.quoteId!).firstOrFail()

    const result = await getPaymentGateway(payment.provider as PaymentProviderName).capture(
      payment.transactionId!
    )

    payment.useTransaction(trx)
    payment.transactionId = result.transactionId
    payment.status = 'captured'
    payment.capturedAt = DateTime.now()
    payment.providerFee = result.providerFee.toFixed(2)
    payment.netAmount = result.netAmount.toFixed(2)
    await payment.save()

    if (quote.stripeTaxCalculationId) {
      await getTaxCalculator().finalize(quote.stripeTaxCalculationId)
    }

    checkoutSession.useTransaction(trx)
    checkoutSession.status = 'completed'
    checkoutSession.completedAt = DateTime.now()
    await checkoutSession.save()

    return payment
  })
}

/**
 * Releases a checkout session's held authorization once no vendor accepted
 * before its expires_at - meant to run on a schedule (see
 * app/jobs/expire_checkout_sessions.ts). Locks the order row and re-checks its
 * status first, so this can't release a hold that vendor acceptance just
 * captured (the same race guard captureCheckoutSession applies from the other
 * direction) - one of the two will find the order already moved and back off.
 *
 * Never throws for one session's failure - callers process many sessions in
 * one run and a single bad one (e.g. the gateway is down) must not stop the
 * rest from expiring.
 */
export async function expireCheckoutSession(checkoutSession: CheckoutSession): Promise<void> {
  await db.transaction(async (trx) => {
    const order = await Order.query({ client: trx })
      .where('quoteId', checkoutSession.quoteId!)
      .forUpdate()
      .first()
    if (order && order.status !== 'open') {
      // A vendor already accepted (or this was already released) - nothing to
      // release.
      return
    }

    // An authorized hold is released; a pending one (customer never finished
    // 3D Secure) holds no money but is abandoned at the provider too.
    const payment = await Payment.query({ client: trx })
      .where('checkoutSessionId', checkoutSession.id)
      .whereIn('status', ['authorized', 'pending'])
      .first()
    if (payment) {
      await getPaymentGateway(payment.provider as PaymentProviderName).cancel(
        payment.transactionId!
      )
      payment.useTransaction(trx)
      payment.status = 'cancelled'
      payment.cancelledAt = DateTime.now()
      await payment.save()
    }

    if (order) {
      order.useTransaction(trx)
      order.status = 'cancelled'
      await order.save()
    }

    checkoutSession.useTransaction(trx)
    checkoutSession.status = 'expired'
    checkoutSession.expiredAt = DateTime.now()
    await checkoutSession.save()
  })
}

import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import Address from '#models/address'
import Customer from '#models/customer'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import QuoteTransformer from '#transformers/quote_transformer'
import ProductionTimeOptionTransformer from '#transformers/production_time_option_transformer'
import {
  configureQuoteValidator,
  createQuoteValidator,
  submitQuoteReviewValidator,
  updateQuoteQuantitiesValidator,
} from '#validators/quote'
import {
  configureManualQuoteValidator,
  declineManualQuoteValidator,
} from '#validators/manual_quote'
import {
  configureManualQuote,
  declineManualQuote,
  ManualQuoteError,
} from '#services/manual_quote_service'
import type { FdmPricingResult } from '#services/fdm_pricing_calculator'
import { getActiveFdmConfig, PricingConfigurationError } from '#services/pricing_config_service'
import {
  configureQuote,
  persistQuote,
  priceLine,
  ProductionTimeInfeasibleError,
  QuoteNotConfigurableError,
  requantifyQuote,
  slowestPrintTimeSeconds,
  UnpriceableLineError,
  unpricedFiles,
  type QuoteAddressInput,
  type ResolvedPricingConfigs,
} from '#services/quote_generation_service'
import { InvalidShippingSelectionError } from '#services/shipping_service'
import {
  getActiveProductionTimeConfig,
  InvalidProductionTimeSelectionError,
  listProductionTimeOptions,
} from '#services/production_time_service'
import { isServiceableCountry } from '#services/serviceable_country_service'
import {
  canReachAnyProject,
  resolveProjectAsAdminVendorOrOwner,
  canReachProject,
} from '#services/project_grant_service'
import { attachLeadCustomer } from '#services/lead_customer_service'
import {
  PaymentAlreadyAuthorizedError,
  QuoteNotReopenableError,
  reopenQuote,
} from '#services/checkout_service'
import { QuoteReviewError, submitQuoteForReview } from '#services/quote_review_service'
import { AccountSuspendedError, actingCustomer } from '#services/identity_service'

/**
 * A manufacturer's custom quote (docs/plans/manual_quotes.md) is priced by its
 * vendor and accepted by paying for it (Step 5), so the instant-quote
 * production-time, quantity and accept endpoints don't apply to it.
 */
const NOT_FOR_MANUAL_QUOTES = "This doesn't apply to a manufacturer's custom quote"

const UNPRICED_PARTS =
  'Some parts need review. Submit your quote for review, or remove those parts.'

/** Statuses of a manual project's quotes its customer may see - never a draft or a held quote. */
const CUSTOMER_VISIBLE_MANUAL_STATUSES: Quote['status'][] = ['sent', 'accepted', 'rejected']

/** Maps a ManualQuoteError to its response (named helpers, which the typed API client understands). */
function manualQuoteErrorResponse(response: HttpContext['response'], error: ManualQuoteError) {
  const body = { error: error.message }
  if (error.status === 404) return response.notFound(body)
  if (error.status === 409) return response.conflict(body)
  return response.unprocessableEntity(body)
}

/** Whether the caller is the project's own customer (manual quote actions are theirs alone). */
async function isProjectCustomer(ctx: HttpContext, project: Project): Promise<boolean> {
  const user = ctx.auth.user
  if (!user || !project.customerId) return false
  const customer = await Customer.findBy('userId', user.id)
  return customer?.id === project.customerId
}

export default class QuotesController {
  /**
   * Every quote for a project a customer, admin or vendor should see - one per lineage
   * (its latest revision only), excluding lineages that ended `rejected` (a
   * dead end). A `needs_review` lineage IS included, so the frontend can
   * render its own "further review needed" message instead of a price. This
   * is how a customer discovers there's more than one quote to review after
   * an admin split, or that their one quote isn't ready yet. Public, same
   * grant/customer/admin/vendor authorization as configure/accept.
   */
  async index(ctx: HttpContext) {
    const { params, response, serialize } = ctx

    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }

    const quotes = await Quote.query()
      .where('projectId', project.id)
      // A manual project's drafts and held quotes are the vendor's own
      // working copies - the customer only ever sees what was sent.
      .if(project.source === 'manual', (query) =>
        query.whereIn('status', CUSTOMER_VISIBLE_MANUAL_STATUSES)
      )
      .preload('items', (q) => q.preload('projectFile'))
      .preload('address')

    // A project only ever had one quote lineage before quote splitting
    // existed - group by lineage root (originQuoteId, or the quote's own id
    // if it IS a root) and keep only the latest revision per lineage.
    const latestByLineage = new Map<number, Quote>()
    for (const quote of quotes) {
      const lineageRoot = quote.originQuoteId ?? quote.id
      const current = latestByLineage.get(lineageRoot)
      if (!current || quote.revision > current.revision) {
        latestByLineage.set(lineageRoot, quote)
      }
    }
    const active = [...latestByLineage.values()].filter((quote) => quote.status !== 'rejected')

    return await serialize(QuoteTransformer.transform(active))
  }

  /**
   * Feeds the quote-configuration production-time picker: every configured
   * tier with its fee, and whether this quote's slowest part can actually be
   * produced in that time. Quote-scoped (unlike shipping options) because
   * feasibility depends on the quote's items. Uses the same config, fee
   * formula, and feasibility check as configure, so an `available` tier is
   * one configure will accept. Public, same grant/customer/admin/vendor
   * authorization as configure/accept.
   */
  async productionTimeOptions(ctx: HttpContext) {
    const { params, response, serialize } = ctx

    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    if (project.source === 'manual') {
      return response.conflict({ error: NOT_FOR_MANUAL_QUOTES })
    }

    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .preload('items', (q) => q.preload('projectFile'))
      .first()
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    const config = await getActiveProductionTimeConfig()
    const options = listProductionTimeOptions(config, await slowestPrintTimeSeconds(quote.items))

    return await serialize(ProductionTimeOptionTransformer.transform(options))
  }

  /**
   * Prices every requested project file and persists the result as a new quote
   * revision.
   *
   * Manufacturing price only - shipping, tax, fees and any cart minimum are
   * checkout concerns and deliberately absent here.
   *
   * Delegates the actual pricing/persistence to quote_generation_service, the
   * same functions the slicer-callback auto-quote path uses, so the two can
   * never price a file differently.
   */
  async store(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    const user = auth.getUserOrFail()
    const { items } = await request.validateUsing(createQuoteValidator)
    if (user.isSuspended) {
      return response.forbidden({
        error: new AccountSuspendedError().message,
        code: 'account_suspended',
      })
    }

    // The project's own customer, acting as a customer.
    const customer = await actingCustomer(ctx)
    const project = customer
      ? await Project.query()
          .where('uuid', params.projectUuid)
          .where('customerId', customer.id)
          .first()
      : null

    // 404 rather than 403 for a project owned by someone else - no reason to
    // confirm it exists.
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    // Manual projects are quoted by their vendor (docs/plans/manual_quotes.md,
    // section 4), never auto-priced.
    if (project.source === 'manual') {
      return response.conflict({
        error: "A manufacturer's custom project is quoted by the manufacturer",
      })
    }

    // One configuration snapshot for the whole quote: every line must be priced
    // against the same version, even if an admin activates a new one mid-request.
    let configs: ResolvedPricingConfigs
    try {
      configs = { fdm: await getActiveFdmConfig() }
    } catch (error) {
      if (error instanceof PricingConfigurationError) {
        logger.error(
          { projectUuid: project.uuid, error: error.message },
          'Pricing configuration unavailable'
        )
        return response.serviceUnavailable({
          error: 'Pricing is unavailable because no valid pricing configuration is active',
        })
      }
      throw error
    }

    const pricedLines: { projectFile: ProjectFile; result: FdmPricingResult }[] = []

    for (const item of items) {
      const projectFile = await ProjectFile.query()
        .where('uuid', item.projectFileUuid)
        .where('projectId', project.id)
        .preload('material')
        .preload('sliceVariants')
        .first()

      if (!projectFile) {
        return response.notFound({
          error: `Project file ${item.projectFileUuid} not found on this project`,
        })
      }

      try {
        const result = priceLine(project, { projectFile, quantity: item.quantity }, configs)
        pricedLines.push({ projectFile, result })
      } catch (error) {
        if (error instanceof UnpriceableLineError) {
          logger.warn(
            { projectFileUuid: projectFile.uuid, error: error.message },
            'Refused to price a project file'
          )
          return response.unprocessableEntity({ error: error.message })
        }
        throw error
      }
    }

    const quote = await persistQuote(project, pricedLines, { createdById: user.id })
    await quote.load('items', (q) => q.preload('projectFile'))
    await quote.load('address')

    return await serialize(QuoteTransformer.transform(quote))
  }

  /**
   * Sets/updates shipping, production time, tax, and shipping address on a
   * quote before the customer accepts it. Public: instant-quote customers
   * are anonymous and authorize with their project grant, same as the rest
   * of this flow.
   *
   * A guest project (no customer yet) must send `email` with the address:
   * the lead is attached before anything else is checked, so it's kept even
   * when the configuration itself is then rejected - a mailing address alone
   * is no use for following up an abandoned quote. Staff configuring on a
   * guest's behalf are exempt.
   */
  async configure(ctx: HttpContext) {
    const { params, request, response, serialize } = ctx

    // Resolved before the body is validated, so someone else's project is a
    // 404 whatever they send, and a manual project gets its own body.
    const reached = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!reached) {
      return response.notFound({ error: 'Project not found' })
    }
    if (reached.source === 'manual') {
      return this.configureManual(ctx, reached)
    }

    const {
      destinationCountry,
      shippingMethod,
      productionTimeBusinessDays,
      addressUuid,
      shippingAddressLabel,
      shippingRecipientName,
      shippingLine1,
      shippingLine2,
      shippingCity,
      shippingState,
      shippingPostalCode,
      email,
      marketingOptIn,
    } = await request.validateUsing(configureQuoteValidator)

    const adminOrVendor = await canReachAnyProject(ctx)
    const project = reached

    if (!project.customerId && !adminOrVendor && !email) {
      return response.unprocessableEntity({
        error: 'An email address is required with the shipping address',
      })
    }
    if (email) {
      await attachLeadCustomer(project, email, marketingOptIn)
    }

    if (!(await isServiceableCountry(destinationCountry))) {
      return response.unprocessableEntity({
        error: `We don't currently ship to "${destinationCountry}"`,
      })
    }

    // Either an existing saved address (scoped to this project's own
    // customer - never another customer's, and never matched at all for a
    // admin/vendor-configured project with no customer yet) or inline fields to
    // create a new one.
    let address: QuoteAddressInput
    if (addressUuid) {
      const existing = await Address.query()
        .where('uuid', addressUuid)
        .where('ownerType', 'customer')
        .where('customerId', project.customerId ?? -1)
        .whereNull('archivedAt')
        .first()
      if (!existing) {
        return response.unprocessableEntity({ error: `Address ${addressUuid} not found` })
      }
      address = {
        mode: 'existing',
        addressId: existing.id,
        line1: existing.line1,
        line2: existing.line2,
        city: existing.city,
        state: existing.state,
        postalCode: existing.postalCode,
      }
    } else {
      if (!shippingRecipientName || !shippingLine1 || !shippingCity || !shippingPostalCode) {
        return response.unprocessableEntity({
          error: 'A shipping address (or a saved addressUuid) is required',
        })
      }
      address = {
        mode: 'new',
        recipientName: shippingRecipientName,
        line1: shippingLine1,
        line2: shippingLine2,
        city: shippingCity,
        state: shippingState,
        postalCode: shippingPostalCode,
        label: shippingAddressLabel,
      }
    }

    const latestQuote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .first()
    if (!latestQuote) {
      return response.notFound({ error: 'Quote not found' })
    }

    try {
      const configured = await configureQuote(project, latestQuote, {
        destinationCountry,
        shippingMethod,
        productionTimeBusinessDays,
        address,
      })
      await configured.load('items', (q) => q.preload('projectFile'))
      await configured.load('address')
      return await serialize(QuoteTransformer.transform(configured))
    } catch (error) {
      if (error instanceof QuoteNotConfigurableError) {
        return response.conflict({ error: error.message })
      }
      if (
        error instanceof ProductionTimeInfeasibleError ||
        error instanceof InvalidShippingSelectionError ||
        error instanceof InvalidProductionTimeSelectionError
      ) {
        return response.unprocessableEntity({ error: error.message })
      }
      if (error instanceof PricingConfigurationError) {
        logger.error(
          { projectUuid: project.uuid, error: error.message },
          'Production-time configuration unavailable'
        )
        return response.serviceUnavailable({
          error: 'Pricing is unavailable because no valid configuration is active',
        })
      }
      throw error
    }
  }

  /**
   * Changes line quantities on a quote before the customer accepts it,
   * writing a new revision (see requantifyQuote). Public, same access as
   * configure above - this is how an instant-quote customer orders more than
   * one of a part, since auto-quoting starts every file at one.
   */
  async updateQuantities(ctx: HttpContext) {
    const { params, request, response, serialize } = ctx
    const { items } = await request.validateUsing(updateQuoteQuantitiesValidator)

    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    if (project.source === 'manual') {
      return response.conflict({ error: NOT_FOR_MANUAL_QUOTES })
    }

    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .preload('items', (q) => q.preload('projectFile'))
      .first()
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    const quantities = new Map<number, number>()
    for (const { projectFileUuid, quantity } of items) {
      const line = quote.items.find((item) => item.projectFile?.uuid === projectFileUuid)
      if (!line) {
        return response.unprocessableEntity({
          error: `Project file ${projectFileUuid} is not on quote ${quote.uuid}`,
        })
      }
      quantities.set(line.projectFileId!, quantity)
    }

    try {
      const revised = await requantifyQuote(project, quote, quantities)
      await revised.load('items', (q) => q.preload('projectFile'))
      await revised.load('address')
      return await serialize(QuoteTransformer.transform(revised))
    } catch (error) {
      if (error instanceof QuoteNotConfigurableError) {
        return response.conflict({ error: error.message })
      }
      if (
        error instanceof UnpriceableLineError ||
        error instanceof ProductionTimeInfeasibleError ||
        error instanceof InvalidShippingSelectionError ||
        error instanceof InvalidProductionTimeSelectionError
      ) {
        return response.unprocessableEntity({ error: error.message })
      }
      if (error instanceof PricingConfigurationError) {
        logger.error(
          { projectUuid: project.uuid, error: error.message },
          'Pricing configuration unavailable'
        )
        return response.serviceUnavailable({
          error: 'Pricing is unavailable because no valid pricing configuration is active',
        })
      }
      throw error
    }
  }

  /**
   * Freezes a fully-configured quote so checkout can authorize payment
   * against it. Public, same access as configure above.
   */
  async accept(ctx: HttpContext) {
    const { params, response, serialize } = ctx

    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    if (project.source === 'manual') {
      return response.conflict({ error: NOT_FOR_MANUAL_QUOTES })
    }

    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .first()
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    if (quote.status === 'accepted') {
      // Idempotent - re-accepting an already-accepted quote is a no-op, not
      // an error.
      await quote.load('items', (q) => q.preload('projectFile'))
      await quote.load('address')
      return await serialize(QuoteTransformer.transform(quote))
    }
    if (quote.status === 'rejected') {
      return response.conflict({ error: `Quote ${quote.uuid} was rejected and cannot be accepted` })
    }
    if (quote.status === 'needs_review') {
      return response.conflict({
        error: `Quote ${quote.uuid} needs a quick review before it can be accepted - please check back shortly`,
      })
    }
    if (
      !quote.destinationCountry ||
      !quote.shippingMethod ||
      quote.productionTimeBusinessDays === null ||
      !quote.addressId
    ) {
      return response.unprocessableEntity({
        error:
          'Quote must be configured (destination, shipping, production time, and shipping address) before it can be accepted',
      })
    }

    const lineageRoot = quote.originQuoteId ?? quote.id
    const latest = await Quote.query()
      .where('projectId', project.id)
      .where((q) => q.where('id', lineageRoot).orWhere('originQuoteId', lineageRoot))
      .orderBy('revision', 'desc')
      .firstOrFail()
    if (latest.id !== quote.id) {
      return response.conflict({
        error: `Quote ${quote.uuid} (revision ${quote.revision}) is no longer the latest revision for this project`,
      })
    }

    // Checking out without the parts that couldn't be priced instantly would
    // silently drop them from the order.
    const unpriced = await unpricedFiles(project.id)
    if (unpriced.length > 0) {
      return response.conflict({ error: UNPRICED_PARTS, code: 'unpriced_parts' })
    }

    quote.status = 'accepted'
    await quote.save()
    await quote.load('items', (q) => q.preload('projectFile'))
    await quote.load('address')

    return await serialize(QuoteTransformer.transform(quote))
  }

  /**
   * Takes back "Continue to payment": an accepted instant quote nobody has paid
   * for becomes an editable draft again (a new revision carrying the same
   * lines and shipping - see checkout_service#reopenQuote). Refused once
   * payment is authorized. Public, same access as accept.
   */
  async reopen(ctx: HttpContext) {
    const { params, response, serialize } = ctx

    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    if (project.source === 'manual') {
      return response.conflict({ error: NOT_FOR_MANUAL_QUOTES })
    }

    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .first()
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    try {
      const reopened = await reopenQuote(project, quote)
      await reopened.load('items', (q) => q.preload('projectFile'))
      await reopened.load('address')
      return await serialize(QuoteTransformer.transform(reopened))
    } catch (error) {
      if (
        error instanceof QuoteNotReopenableError ||
        error instanceof PaymentAlreadyAuthorizedError
      ) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
  }

  /**
   * Submits an instant quote for review when some of its parts can't be
   * priced instantly (see quote_review_service.ts). Same access as accept.
   * A guest with no email on the project must give one - it's where the
   * price is sent.
   */
  async submitReview(ctx: HttpContext) {
    const { params, request, response, serialize, auth } = ctx
    const { email, marketingOptIn, items, note } = await request.validateUsing(
      submitQuoteReviewValidator
    )

    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    if (project.source === 'manual') {
      return response.conflict({ error: NOT_FOR_MANUAL_QUOTES })
    }

    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .first()
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    if (!project.customerId && !email) {
      return response.unprocessableEntity({
        error: "Add your email so we can send you the price when it's ready",
      })
    }

    try {
      const submitted = await submitQuoteForReview(
        project,
        quote,
        { items, note },
        auth.user?.id ?? null
      )
      if (email) {
        await attachLeadCustomer(project, email, marketingOptIn)
      }
      await submitted.load('items', (q) => q.preload('projectFile'))
      await submitted.load('address')
      return await serialize(QuoteTransformer.transform(submitted))
    } catch (error) {
      if (error instanceof QuoteReviewError) {
        return error.status === 409
          ? response.conflict({ error: error.message })
          : response.unprocessableEntity({ error: error.message })
      }
      throw error
    }
  }

  /**
   * One quote, by uuid. A manual project's drafts and held quotes are only
   * visible to its vendor and admins (canReachProject), never the customer.
   */
  async show(ctx: HttpContext) {
    const { params, response, serialize } = ctx
    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .preload('items', (q) => q.preload('projectFile'))
      .preload('address')
      .first()
    const hidden =
      quote &&
      project.source === 'manual' &&
      !CUSTOMER_VISIBLE_MANUAL_STATUSES.includes(quote.status) &&
      !(await canReachProject(ctx, project))
    if (!quote || hidden) {
      return response.notFound({ error: 'Quote not found' })
    }
    return await serialize(QuoteTransformer.transform(quote))
  }

  /**
   * PATCH :projectUuid/quotes/:uuid/decline - the customer turns down a
   * manufacturer's custom quote. The optional reason is sent to the thread as
   * their own (moderated) message.
   */
  async decline(ctx: HttpContext) {
    const { params, request, response, serialize } = ctx
    const { reason } = await request.validateUsing(declineManualQuoteValidator)
    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    if (project.source !== 'manual') {
      return response.conflict({ error: 'Only a custom quote from a manufacturer can be declined' })
    }
    if (!(await isProjectCustomer(ctx, project))) {
      return response.forbidden({ error: 'Only the customer can decline this quote' })
    }
    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .whereIn('status', CUSTOMER_VISIBLE_MANUAL_STATUSES)
      .first()
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }
    try {
      await declineManualQuote(project, quote, reason)
    } catch (error) {
      if (error instanceof ManualQuoteError) {
        return manualQuoteErrorResponse(response, error)
      }
      throw error
    }
    await quote.load('items', (q) => q.preload('projectFile'))
    await quote.load('address')
    return await serialize(QuoteTransformer.transform(quote))
  }

  /**
   * Configure for a manufacturer's custom quote: the shipping address (which
   * must match where the vendor priced shipping to) and tax on the vendor's
   * lines. No shipping method or production time - the vendor set those.
   * Account only: the project's own customer.
   */
  private async configureManual(ctx: HttpContext, project: Project) {
    const { params, request, response, serialize } = ctx
    const input = await request.validateUsing(configureManualQuoteValidator)
    if (!(await isProjectCustomer(ctx, project))) {
      return response.forbidden({ error: 'Only the customer can configure this quote' })
    }
    const quote = await Quote.query()
      .where('uuid', params.uuid)
      .where('projectId', project.id)
      .whereIn('status', CUSTOMER_VISIBLE_MANUAL_STATUSES)
      .first()
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    let address: Parameters<typeof configureManualQuote>[2]['address']
    if (input.addressUuid) {
      address = { mode: 'existing', addressUuid: input.addressUuid }
    } else {
      if (
        !input.shippingRecipientName ||
        !input.shippingLine1 ||
        !input.shippingCity ||
        !input.shippingPostalCode
      ) {
        return response.unprocessableEntity({
          error: 'A shipping address (or a saved addressUuid) is required',
        })
      }
      address = {
        mode: 'new',
        recipientName: input.shippingRecipientName,
        line1: input.shippingLine1,
        line2: input.shippingLine2,
        city: input.shippingCity,
        state: input.shippingState,
        postalCode: input.shippingPostalCode,
        label: input.shippingAddressLabel,
      }
    }

    try {
      await configureManualQuote(project, quote, {
        address,
        destinationCountry: input.destinationCountry,
      })
    } catch (error) {
      if (error instanceof ManualQuoteError) {
        return manualQuoteErrorResponse(response, error)
      }
      throw error
    }
    await quote.load('items', (q) => q.preload('projectFile'))
    await quote.load('address')
    return await serialize(QuoteTransformer.transform(quote))
  }
}

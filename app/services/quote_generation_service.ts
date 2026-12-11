/**
 * Builds a priced quote revision for a project.
 *
 * Shared by the explicit quote endpoint and the automatic quoting that runs when
 * a project's files finish slicing, so the two can never price differently.
 */
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import type QuoteItem from '#models/quote_item'
import {
  calculateFdmPrice,
  roundCurrency,
  InvalidPricingInputError,
  type FdmPricingResult,
  type ResolvedFdmPricingConfig,
} from '#services/fdm_pricing_calculator'
import { buildFdmPricingInputs } from '#services/project_file_pricing_inputs'
import { getActiveFdmConfig } from '#services/pricing_config_service'
import { resolveShippingFee, type ShippingMethod } from '#services/shipping_service'
import {
  computeProductionTimeFee,
  getActiveProductionTimeConfig,
  isProductionTimeFeasible,
} from '#services/production_time_service'
import { getTaxCalculator } from '#services/tax_calculator_service'
import { createAddress } from '#services/address_service'
import { hasAnyCapableVendor } from '#services/order_routing_service'

export type QuoteLineRequest = { projectFile: ProjectFile; quantity: number }

/**
 * One resolved config per technology that currently has a real pricing
 * calculator. Only `fdm` exists today - `sla`/`sls` are added here (not as a
 * signature change to priceLine) once their calculators and config tables
 * exist, per docs/DATABASE_FLOW.md's staged rollout. Null when the technology
 * has no active configuration: its lines are then unpriceable (go to review).
 */
export type ResolvedPricingConfigs = {
  fdm: ResolvedFdmPricingConfig | null
}

export class UnpriceableLineError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnpriceableLineError'
  }
}

/** Plain string column, not a DB enum - a future second trigger is just a new value here. */
export type QuoteReviewReason =
  | 'unfulfillable_technology_mix'
  | 'prohibited_item_suspected'
  // The customer submitted parts the pricing engine can't price (e.g. SLA/SLS)
  // for staff to price by hand - see QuotesController#submitReview and
  // AdminQuotesController#price.
  | 'manual_pricing_required'

/**
 * A line staff priced by hand (AdminQuotesController#price). Its unit price is
 * kept while the part's technology and material stay the same - quantity
 * changes multiply it, and requotes carry it over (see
 * auto_quote_service.ts) - because the pricing engine can't reproduce it.
 */
export type ManualPricingSnapshot = {
  manual: true
  technology: string | null
  materialId: number | null
  unitPrice: string
  pricedById: number
  pricedAt: string
}

export function isManualSnapshot(snapshot: unknown): snapshot is ManualPricingSnapshot {
  return (
    typeof snapshot === 'object' &&
    snapshot !== null &&
    (snapshot as { manual?: unknown }).manual === true
  )
}

/** A quote_items row for a hand-priced line at `quantity`. */
export function manualLineToItem(
  projectFile: ProjectFile,
  snapshot: ManualPricingSnapshot,
  quantity: number
) {
  return {
    projectFileId: projectFile.id,
    itemType: 'printing',
    description: projectFile.originalName,
    quantity,
    unitPrice: snapshot.unitPrice,
    total: roundCurrency(Number(snapshot.unitPrice) * quantity).toFixed(2),
    pricingConfigId: null,
    pricingSnapshot: snapshot,
  }
}

/**
 * The project's measured parts that have no line on the current quote - what
 * the customer must submit for review (or remove) before checking out. A
 * project split into several lineages counts a part as priced when the latest
 * revision of any live lineage has it; older revisions don't count (a part
 * switched from FDM to SLA is still on the FDM-era revisions). Failed and
 * still-slicing files aren't included - they can't be priced by anyone yet.
 */
export async function unpricedFiles(projectId: number): Promise<ProjectFile[]> {
  const quotes = await Quote.query().where('projectId', projectId).preload('items')
  const latestByLineage = new Map<number, Quote>()
  for (const quote of quotes) {
    const root = quote.originQuoteId ?? quote.id
    const current = latestByLineage.get(root)
    if (!current || quote.revision > current.revision) latestByLineage.set(root, quote)
  }
  const priced = new Set<number>()
  for (const quote of latestByLineage.values()) {
    if (quote.status === 'rejected') continue
    for (const item of quote.items) if (item.projectFileId !== null) priced.add(item.projectFileId)
  }
  const files = await ProjectFile.query()
    .where('projectId', projectId)
    .where('status', 'completed')
    .orderBy('id')
  return files.filter((file) => !priced.has(file.id))
}

/**
 * The distinct set of technologies a quote's items need a vendor to
 * fulfill - quote-item-level analog of
 * order_routing_service.ts#getRequiredTechnologies, for re-deriving this
 * without the in-memory pricing context persistQuote already has (e.g. from
 * the admin review queue).
 */
export async function getRequiredTechnologiesForQuote(quote: Quote): Promise<string[]> {
  await quote.load('items', (q) => q.preload('projectFile'))
  const technologies = new Set<string>()
  for (const item of quote.items) {
    // A file with no technology (a manual project's file) requires none.
    if (item.projectFile?.technology) {
      technologies.add(item.projectFile.technology)
    }
  }
  return [...technologies]
}

/**
 * Prices one line. Throws UnpriceableLineError when the file can't be priced -
 * callers decide whether that fails the request or merely drops the line.
 *
 * Dispatches on the file's technology so a project mixing e.g. FDM and SLA
 * files prices each line against the right calculator/config once SLA has
 * one - today only 'fdm' has a real case, everything else is unpriceable.
 */
export function priceLine(
  project: Project,
  { projectFile, quantity }: QuoteLineRequest,
  configs: ResolvedPricingConfigs
): FdmPricingResult {
  if (!projectFile.material) {
    throw new UnpriceableLineError(`Project file ${projectFile.uuid} has no material assigned`)
  }

  switch (projectFile.technology) {
    case 'fdm':
      // Too big for the printer: the slicer measured it without slicing, so
      // there's nothing to price from. Staff quote it through review.
      if (projectFile.exceedsBuildVolume) {
        throw new UnpriceableLineError(
          `Project file ${projectFile.uuid} is larger than the printer's build volume`
        )
      }
      if (!configs.fdm) {
        throw new UnpriceableLineError(
          `Project file ${projectFile.uuid}: no active pricing configuration for "fdm"`
        )
      }
      return priceFdmLine(project, projectFile, quantity, configs.fdm)
    case 'sla':
    case 'sls':
      throw new UnpriceableLineError(
        `Project file ${projectFile.uuid} technology "${projectFile.technology}" is not priceable yet`
      )
    default:
      throw new UnpriceableLineError(
        `Project file ${projectFile.uuid} has an unrecognized technology "${projectFile.technology}"`
      )
  }
}

function priceFdmLine(
  project: Project,
  projectFile: ProjectFile,
  quantity: number,
  config: ResolvedFdmPricingConfig
): FdmPricingResult {
  try {
    const result = calculateFdmPrice(
      buildFdmPricingInputs(projectFile, projectFile.material!, quantity),
      config
    )

    if (result.calculation.bulkFloorExceedsVariablePrice) {
      logger.warn(
        {
          projectFileUuid: projectFile.uuid,
          pricingConfigId: config.id,
          bulkFloorPrice: result.calculation.bulkFloorPrice,
          variablePrice: result.calculation.variablePrice,
        },
        'Bulk floor exceeds the variable price; unit price rises with quantity'
      )
    }

    logger.info(
      {
        projectUuid: project.uuid,
        projectFileUuid: projectFile.uuid,
        pricingConfigId: config.id,
        pricingConfigVersion: config.version,
        quantity: result.quantity,
        modelGrams: result.slicerInputs.modelGrams,
        supportGrams: result.slicerInputs.supportGrams,
        printHours: result.slicerInputs.printHours,
        variablePrice: result.calculation.variablePrice,
        bulkUnitPrice: result.calculation.bulkUnitPrice,
        isOversize: result.calculation.isOversize,
        finalPrice: result.calculation.finalPrice,
      },
      'Priced quote line item'
    )

    return result
  } catch (error) {
    if (error instanceof InvalidPricingInputError) {
      throw new UnpriceableLineError(error.message)
    }
    throw error
  }
}

export type PricedLine = { projectFile: ProjectFile; result: FdmPricingResult }

/** The quote_items row for a freshly priced line. */
function pricedLineToItem({ projectFile, result }: PricedLine) {
  return {
    projectFileId: projectFile.id,
    itemType: 'printing',
    description: projectFile.originalName,
    quantity: result.quantity,
    // Display convenience only. Because it is rounded before display,
    // unitPrice * quantity will not always equal total - the authoritative
    // figures are total and the full-precision pricingSnapshot.
    unitPrice: roundCurrency(result.calculation.finalPrice / result.quantity).toFixed(2),
    total: result.calculation.finalPriceRounded.toFixed(2),
    // Read from the line's own result, not a single shared config - once a
    // quote can mix technologies, different lines are priced against
    // different configs.
    pricingConfigId: result.pricingConfiguration.id,
    pricingSnapshot: result,
  }
}

/**
 * Persists a new quote revision from already-priced lines.
 *
 * Locks the project row before reading the latest revision: files finish slicing
 * in parallel and SQS delivers at least once, so two callers can otherwise
 * observe the same "latest" and both write revision N+1.
 *
 * Pass `originQuoteId` when this revises an existing lineage (an auto-requote),
 * otherwise the new quote becomes a lineage root of its own.
 */
export async function persistQuote(
  project: Project,
  pricedLines: PricedLine[],
  options: {
    createdById?: number | null
    originQuoteId?: number | null
    trx?: TransactionClientContract
    /**
     * Extra lines carried over as-is - hand-priced lines a requote keeps
     * (see auto_quote_service.ts). Already in quote_items shape.
     */
    keptItems?: ReturnType<typeof manualLineToItem>[]
    /** A review still pending on the previous revision, carried forward. */
    review?: { reason: QuoteReviewReason; request: Quote['reviewRequest'] } | null
  } = {}
): Promise<Quote> {
  const keptItems = options.keptItems ?? []
  const subtotal = roundCurrency(
    pricedLines.reduce((sum, line) => sum + line.result.calculation.finalPriceRounded, 0) +
      keptItems.reduce((sum, item) => sum + Number(item.total), 0)
  )

  // Best-effort: an initial quote has no destination yet, so tax can't be
  // computed and shipping isn't chosen - only the production-time default is
  // knowable up front. Missing/invalid config must not block quote creation
  // itself; configureQuote is what actually requires a valid one.
  let standardBusinessDays: number | null = null
  try {
    standardBusinessDays = (await getActiveProductionTimeConfig()).standardBusinessDays
  } catch {
    standardBusinessDays = null
  }

  // Flags a quote that can't proceed as-is (e.g. its items span technologies
  // no single vendor covers) for review, rather than letting it silently
  // become an unfulfillable order later - see docs on Quote.status's
  // 'needs_review' value.
  const requiredTechnologies = [
    ...new Set(
      [
        ...pricedLines.map((line) => line.projectFile.technology),
        ...keptItems.map((item) => item.pricingSnapshot.technology),
      ].filter((technology): technology is NonNullable<typeof technology> => technology !== null)
    ),
  ]
  // Nothing priced yet (e.g. every part waits for review) is nothing to fulfil yet.
  const fulfillable =
    requiredTechnologies.length === 0 ? true : await hasAnyCapableVendor(requiredTechnologies)
  // A file whose name names a prohibited item holds the quote for a moderator
  // (file_name_moderation_service.ts) - ahead of any other review reason.
  const prohibitedSuspected = pricedLines.some(
    (line) => line.projectFile.moderationFlag === 'prohibited_item_suspected'
  )
  const reviewReason: QuoteReviewReason | null = prohibitedSuspected
    ? 'prohibited_item_suspected'
    : options.review
      ? options.review.reason
      : fulfillable
        ? null
        : 'unfulfillable_technology_mix'

  const run = async (trx: TransactionClientContract) => {
    // Row lock, not a model refresh - this is what serializes concurrent
    // callers so they can't both read the same latest revision.
    await Project.query({ client: trx }).where('id', project.id).forUpdate().first()

    const latest = await Quote.query({ client: trx })
      .where('projectId', project.id)
      .orderBy('revision', 'desc')
      .first()

    const quote = await Quote.create(
      {
        uuid: string.uuid(),
        projectId: project.id,
        // Null for system-generated anonymous quotes - there is no author.
        createdById: options.createdById ?? null,
        originQuoteId: options.originQuoteId ?? null,
        revision: (latest?.revision ?? 0) + 1,
        subtotal: subtotal.toFixed(2),
        // Not yet known - no destination to calculate tax against until the
        // customer configures the quote (see configureQuote below).
        tax: '0.00',
        total: subtotal.toFixed(2),
        status: reviewReason ? 'needs_review' : 'draft',
        reviewReason,
        reviewRequest:
          reviewReason && reviewReason === options.review?.reason ? options.review.request : null,
        generatedBy: 'system',
        productionTimeBusinessDays: standardBusinessDays,
        // Explicit null, not omitted - an omitted FK leaves the in-memory
        // instance's addressId as `undefined`, which Lucid's belongsTo
        // preload (quote.load('address') in quotes_controller.ts) refuses to
        // treat as "no related row" and throws on instead of a real null.
        addressId: null,
      },
      { client: trx }
    )

    await quote.related('items').createMany([...pricedLines.map(pricedLineToItem), ...keptItems])

    return quote
  }

  return options.trx ? run(options.trx) : db.transaction(run)
}

export class QuoteNotConfigurableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QuoteNotConfigurableError'
  }
}

export class ProductionTimeInfeasibleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProductionTimeInfeasibleError'
  }
}

/**
 * Either an existing saved address (looked up and ownership-checked by the
 * controller against the resolved project's customer) or the inline fields
 * to create a new one. Both branches carry the street-address fields
 * (not just `addressId` for 'existing') so the tax calculator always has
 * what it needs without a second lookup here.
 */
export type QuoteAddressInput =
  | {
      mode: 'existing'
      addressId: number
      line1: string
      line2: string | null
      city: string
      state: string | null
      postalCode: string
    }
  | {
      mode: 'new'
      recipientName: string
      line1: string
      line2?: string | null
      city: string
      state?: string | null
      postalCode: string
      label?: string | null
    }

export type QuoteConfigurationInput = {
  destinationCountry: string
  shippingMethod: ShippingMethod
  productionTimeBusinessDays: number
  address: QuoteAddressInput
}

export type ComputedQuotePricing = {
  shippingFeeAmount: number
  productionTimeFeeAmount: number
  taxAmount: number
  stripeTaxCalculationId: string
  total: number
}

/**
 * The print time production-time feasibility is judged against - the
 * slowest part in `items`. Shared with the production-time options endpoint
 * so what it marks available is exactly what configure accepts.
 */
export async function slowestPrintTimeSeconds(items: QuoteItem[]): Promise<number> {
  return Math.max(
    0,
    ...(await Promise.all(
      items.map(async (item) => {
        await item.load('projectFile')
        return item.projectFile?.printTimeEstimatedSeconds ?? 0
      })
    ))
  )
}

/**
 * Shipping fee, production-time feasibility + fee, and tax - the real
 * pricing computation, shared by `configureQuote` (normal path) and
 * `quote_split_service.ts` (finalizing each resulting quote after a split).
 * Feasibility is checked against the slowest item in *this* `items` set, so
 * callers must pass the actual set that will be billed, not a superset.
 */
export async function computeShippingProductionAndTax(
  destinationCountry: string,
  shippingMethod: ShippingMethod,
  productionTimeBusinessDays: number,
  subtotal: number,
  items: QuoteItem[],
  destinationAddress: {
    line1: string
    line2?: string | null
    city: string
    state?: string | null
    postalCode: string
  }
): Promise<ComputedQuotePricing> {
  const shippingFeeAmount = resolveShippingFee(destinationCountry, shippingMethod)

  const productionTimeConfig = await getActiveProductionTimeConfig()
  if (!isProductionTimeFeasible(await slowestPrintTimeSeconds(items), productionTimeBusinessDays)) {
    throw new ProductionTimeInfeasibleError(
      `${productionTimeBusinessDays} business days is not enough time to produce this order`
    )
  }
  const productionTimeFeeAmount = computeProductionTimeFee(
    productionTimeBusinessDays,
    productionTimeConfig
  )

  const taxCalculator = getTaxCalculator()
  const { calculationId, taxAmount } = await taxCalculator.calculate({
    destinationCountry,
    destinationAddress: {
      line1: destinationAddress.line1,
      line2: destinationAddress.line2 ?? null,
      city: destinationAddress.city,
      state: destinationAddress.state ?? null,
      postalCode: destinationAddress.postalCode,
    },
    lineItems: [
      { description: 'Manufacturing', amount: subtotal },
      { description: 'Shipping', amount: shippingFeeAmount },
      { description: 'Production time', amount: productionTimeFeeAmount },
    ],
  })

  const total = roundCurrency(subtotal + shippingFeeAmount + productionTimeFeeAmount + taxAmount)

  return {
    shippingFeeAmount,
    productionTimeFeeAmount,
    taxAmount,
    stripeTaxCalculationId: calculationId,
    total,
  }
}

/**
 * Sets/updates shipping, production time, and tax on a quote - the customer-
 * facing "configure before you accept" step. Manufacturing prices are NOT
 * recomputed here: the existing quote's items are cloned forward unchanged
 * into a new revision, so this can't accidentally reprice a part just because
 * the customer picked a shipping method (and can't drift from a pricing-config
 * change happening concurrently, since it never re-reads pricing config at
 * all).
 *
 * A `'needs_review'` quote is allowed through - the customer's destination/
 * shipping/production-time choice and address still get recorded on a new
 * revision, but shipping/production/tax computation is skipped entirely
 * (see computeShippingProductionAndTax above): checking production-time
 * feasibility against a still-combined, not-yet-split multi-technology item
 * set would be meaningless, and a real Stripe Tax call for a total that will
 * never be charged (the combined quote never reaches checkout) is pure
 * waste. The revision stays `'needs_review'`; pricing is computed once real
 * pricing makes sense - either by `quote_split_service.ts` per resulting
 * quote, or by a later `configure` call once the quote is no longer flagged.
 *
 * Throws QuoteNotConfigurableError if `latestQuote` isn't actually the
 * latest revision *within its own lineage* (stale client state; see
 * quotes.origin_quote_id - a project can have independent lineages once a
 * quote has been split) or is already accepted/rejected (a quote is frozen
 * once accepted - see docs/DATABASE_FLOW.md). Throws
 * ProductionTimeInfeasibleError if the selected turnaround doesn't fit the
 * slowest item's own print time. InvalidShippingSelectionError/
 * InvalidProductionTimeSelectionError propagate from the shipping/
 * production-time services for an invalid selection.
 */
export async function configureQuote(
  project: Project,
  latestQuote: Quote,
  input: QuoteConfigurationInput
): Promise<Quote> {
  const lineageRoot = await assertRevisable(project, latestQuote, 'configured')

  await latestQuote.load('items')

  const needsReview = latestQuote.status === 'needs_review'
  const pricing = needsReview
    ? null
    : await computeShippingProductionAndTax(
        input.destinationCountry,
        input.shippingMethod,
        input.productionTimeBusinessDays,
        Number(latestQuote.subtotal),
        latestQuote.items,
        {
          line1: input.address.line1,
          line2: input.address.line2 ?? null,
          city: input.address.city,
          state: input.address.state ?? null,
          postalCode: input.address.postalCode,
        }
      )

  return db.transaction(async (trx) => {
    await Project.query({ client: trx }).where('id', project.id).forUpdate().first()

    let addressId: number
    if (input.address.mode === 'existing') {
      addressId = input.address.addressId
    } else {
      const address = await createAddress(
        {
          ownerType: 'customer',
          customerId: project.customerId ?? null,
          label: input.address.label ?? null,
          recipientName: input.address.recipientName,
          line1: input.address.line1,
          line2: input.address.line2 ?? null,
          city: input.address.city,
          state: input.address.state ?? null,
          postalCode: input.address.postalCode,
          country: input.destinationCountry,
        },
        trx
      )
      addressId = address.id
    }

    const configured = await Quote.create(
      {
        uuid: string.uuid(),
        projectId: project.id,
        createdById: latestQuote.createdById,
        originQuoteId: lineageRoot,
        revision: latestQuote.revision + 1,
        subtotal: latestQuote.subtotal,
        tax: pricing ? pricing.taxAmount.toFixed(2) : '0.00',
        total: pricing ? pricing.total.toFixed(2) : latestQuote.subtotal,
        status: needsReview ? 'needs_review' : 'draft',
        reviewReason: needsReview ? latestQuote.reviewReason : null,
        reviewRequest: needsReview ? latestQuote.reviewRequest : null,
        generatedBy: latestQuote.generatedBy,
        destinationCountry: input.destinationCountry,
        shippingMethod: input.shippingMethod,
        shippingFeeAmount: pricing ? pricing.shippingFeeAmount.toFixed(2) : null,
        productionTimeBusinessDays: input.productionTimeBusinessDays,
        productionTimeFeeAmount: pricing ? pricing.productionTimeFeeAmount.toFixed(2) : null,
        stripeTaxCalculationId: pricing ? pricing.stripeTaxCalculationId : null,
        addressId,
      },
      { client: trx }
    )

    await configured.related('items').createMany(
      latestQuote.items.map((item) => ({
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

    return configured
  })
}

/**
 * Whether `quote` is still the latest revision *within its own lineage* (a
 * project can have independent lineages once a quote has been split). Pay and
 * reopen use it so an older revision - e.g. an accepted one the customer has
 * since reopened and changed - can't be acted on from a stale tab.
 */
export async function isLatestInLineage(quote: Quote): Promise<boolean> {
  const lineageRoot = quote.originQuoteId ?? quote.id
  const currentLatest = await Quote.query()
    .where('projectId', quote.projectId!)
    .where((q) => q.where('id', lineageRoot).orWhere('originQuoteId', lineageRoot))
    .orderBy('revision', 'desc')
    .firstOrFail()
  return currentLatest.id === quote.id
}

/**
 * Guards shared by everything that writes a customer-driven revision: the
 * quote must still be open (not accepted/rejected - a quote is frozen once
 * accepted, see docs/DATABASE_FLOW.md) and must be the latest revision
 * *within its own lineage* (stale client state otherwise; a project can have
 * independent lineages once a quote has been split). Returns the lineage root
 * the new revision belongs to.
 */
async function assertRevisable(project: Project, latestQuote: Quote, action: string) {
  if (
    latestQuote.status !== 'draft' &&
    latestQuote.status !== 'sent' &&
    latestQuote.status !== 'needs_review'
  ) {
    throw new QuoteNotConfigurableError(
      `Quote ${latestQuote.uuid} is ${latestQuote.status} and can no longer be ${action}`
    )
  }

  const lineageRoot = latestQuote.originQuoteId ?? latestQuote.id
  const currentLatest = await Quote.query()
    .where('projectId', project.id)
    .where((q) => q.where('id', lineageRoot).orWhere('originQuoteId', lineageRoot))
    .orderBy('revision', 'desc')
    .firstOrFail()
  if (currentLatest.id !== latestQuote.id) {
    throw new QuoteNotConfigurableError(
      `Quote ${latestQuote.uuid} (revision ${latestQuote.revision}) is no longer the latest revision for this project`
    )
  }

  return lineageRoot
}

/**
 * Changes line quantities on an open quote, as a new revision in the same
 * lineage - quotes are immutable snapshots, so the old revision is kept as-is.
 *
 * `quantities` maps project file id to its new quantity; lines not in it keep
 * theirs. Only changed lines are repriced (against the currently active
 * config); unchanged lines are cloned forward with their original snapshot,
 * same as configureQuote. Returns `latestQuote` itself, with no new revision,
 * when nothing actually changes.
 *
 * Tax depends on the subtotal, so a quote that was already configured has its
 * shipping/production-time/tax recomputed with the same selection and address.
 * An unconfigured or `needs_review` quote gets none of that - see
 * configureQuote for why `needs_review` skips it.
 *
 * Throws QuoteNotConfigurableError (see assertRevisable), UnpriceableLineError
 * if a changed line can't be priced, PricingConfigurationError if no pricing
 * config is active, and whatever computeShippingProductionAndTax throws.
 */
export async function requantifyQuote(
  project: Project,
  latestQuote: Quote,
  quantities: Map<number, number>
): Promise<Quote> {
  const lineageRoot = await assertRevisable(project, latestQuote, 'changed')

  await latestQuote.load('items', (q) =>
    q.preload('projectFile', (file) => file.preload('material').preload('sliceVariants'))
  )

  const changed = latestQuote.items.filter((item) => {
    const quantity = item.projectFileId === null ? undefined : quantities.get(item.projectFileId)
    return quantity !== undefined && quantity !== item.quantity
  })
  if (changed.length === 0) {
    return latestQuote
  }

  // One configuration snapshot for every repriced line, same as QuotesController#store.
  const configs: ResolvedPricingConfigs = { fdm: await getActiveFdmConfig() }

  const items = latestQuote.items.map((item) => {
    if (!changed.includes(item)) {
      return {
        projectFileId: item.projectFileId,
        itemType: item.itemType,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total,
        pricingConfigId: item.pricingConfigId,
        pricingSnapshot: item.pricingSnapshot,
      }
    }
    if (!item.projectFile) {
      throw new UnpriceableLineError(`Quote ${latestQuote.uuid} has a line with no project file`)
    }
    const projectFile = item.projectFile
    const quantity = quantities.get(projectFile.id)!
    if (isManualSnapshot(item.pricingSnapshot)) {
      return manualLineToItem(projectFile, item.pricingSnapshot, quantity)
    }
    return pricedLineToItem({
      projectFile,
      result: priceLine(project, { projectFile, quantity }, configs),
    })
  })

  const subtotal = roundCurrency(items.reduce((sum, item) => sum + Number(item.total), 0))

  const configured =
    latestQuote.status !== 'needs_review' &&
    latestQuote.addressId !== null &&
    latestQuote.destinationCountry !== null &&
    latestQuote.shippingMethod !== null &&
    latestQuote.productionTimeBusinessDays !== null

  let pricing: ComputedQuotePricing | null = null
  if (configured) {
    await latestQuote.load('address')
    pricing = await computeShippingProductionAndTax(
      latestQuote.destinationCountry!,
      latestQuote.shippingMethod!,
      latestQuote.productionTimeBusinessDays!,
      subtotal,
      latestQuote.items,
      latestQuote.address
    )
  }

  return db.transaction(async (trx) => {
    await Project.query({ client: trx }).where('id', project.id).forUpdate().first()

    const revised = await Quote.create(
      {
        uuid: string.uuid(),
        projectId: project.id,
        createdById: latestQuote.createdById,
        originQuoteId: lineageRoot,
        revision: latestQuote.revision + 1,
        subtotal: subtotal.toFixed(2),
        tax: pricing ? pricing.taxAmount.toFixed(2) : '0.00',
        total: pricing ? pricing.total.toFixed(2) : subtotal.toFixed(2),
        status: latestQuote.status,
        reviewReason: latestQuote.reviewReason,
        reviewRequest: latestQuote.reviewRequest,
        generatedBy: latestQuote.generatedBy,
        destinationCountry: latestQuote.destinationCountry,
        shippingMethod: latestQuote.shippingMethod,
        shippingFeeAmount: pricing ? pricing.shippingFeeAmount.toFixed(2) : null,
        productionTimeBusinessDays: latestQuote.productionTimeBusinessDays,
        productionTimeFeeAmount: pricing ? pricing.productionTimeFeeAmount.toFixed(2) : null,
        stripeTaxCalculationId: pricing ? pricing.stripeTaxCalculationId : null,
        // Explicit null rather than undefined - see persistQuote.
        addressId: latestQuote.addressId ?? null,
      },
      { client: trx }
    )

    await revised.related('items').createMany(items)

    return revised
  })
}

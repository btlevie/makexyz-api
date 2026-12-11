/**
 * Automatic instant quoting.
 *
 * The product promise is upload -> price with no account and no extra step, but
 * a quote cannot be built at upload time: pricing needs grams and print time,
 * which only arrive on the slicer callback. So quoting is triggered from that
 * callback instead, once every file on the project has finished slicing.
 */
import logger from '@adonisjs/core/services/logger'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import { findActiveFdmConfig, PricingConfigurationError } from '#services/pricing_config_service'
import {
  computeShippingProductionAndTax,
  isManualSnapshot,
  manualLineToItem,
  persistQuote,
  priceLine,
  UnpriceableLineError,
  type QuoteLineRequest,
} from '#services/quote_generation_service'
import type { FdmPricingResult } from '#services/fdm_pricing_calculator'

/** Files in these states are still working; the project isn't ready to price. */
const IN_FLIGHT_STATUSES = ['pending', 'processing']

/**
 * One of each part for a file that has never been quoted. A requote carries
 * forward whatever quantity the customer set on the previous revision.
 */
const DEFAULT_QUANTITY = 1

/**
 * Quotes a project if all of its files are done slicing, otherwise does nothing.
 * Returns the new revision, or null when nothing was written.
 *
 * `evenIfSlicing` prices the completed files without waiting for files still
 * in flight - for a removal, which must drop the removed part from the price
 * now rather than when an unrelated upload finishes slicing. The in-flight
 * files join a later revision when their own slicer callback requotes.
 *
 * Never throws: this runs inside the slicer callback, and failing to price must
 * not fail the callback and send the slicing job back for a retry it can't fix.
 */
export async function autoQuoteProjectIfReady(
  projectId: number | null,
  options: { evenIfSlicing?: boolean } = {}
): Promise<Quote | null> {
  if (!projectId) {
    return null
  }

  try {
    const project = await Project.find(projectId)
    if (!project) {
      return null
    }

    const projectFiles = await ProjectFile.query()
      .where('projectId', project.id)
      .preload('material')
      .preload('sliceVariants')

    if (
      !options.evenIfSlicing &&
      projectFiles.some((file) => IN_FLIGHT_STATUSES.includes(file.status))
    ) {
      return null
    }

    // A single unsliceable file must not cost the customer their whole price -
    // quote what did succeed and leave the failures to be reported separately.
    const completed = projectFiles.filter((file) => file.status === 'completed')
    if (completed.length === 0) {
      logger.warn(
        { projectUuid: project.uuid, fileCount: projectFiles.length },
        'Every file failed slicing; nothing to quote'
      )
      return null
    }

    // A project only ever had one quote lineage before quote splitting
    // existed. If it already has more than one (an admin split it), there's
    // no established rule for which lineage a newly-completed file should
    // join - reconciling that is a real design question, not something to
    // guess at here. Skip auto-quoting entirely rather than silently
    // creating a new, overlapping quote; the manual/staff
    // POST :projectUuid/quotes endpoint remains available if someone needs
    // to quote these files explicitly.
    const existingQuotes = await Quote.query()
      .where('projectId', project.id)
      .whereNot('status', 'rejected')
      .preload('items')
    const lineageRoots = new Set(existingQuotes.map((q) => q.originQuoteId ?? q.id))
    if (lineageRoots.size > 1) {
      logger.warn(
        { projectUuid: project.uuid, lineageCount: lineageRoots.size },
        'Skipped auto-quoting: project already has multiple quote lineages (likely split)'
      )
      return null
    }

    // A requote (e.g. after a material change) revises the existing lineage
    // and keeps the quantities the customer chose on its latest revision.
    const [lineageRoot] = lineageRoots
    const latestQuote = existingQuotes.reduce<Quote | null>(
      (latest, quote) => (!latest || quote.revision > latest.revision ? quote : latest),
      null
    )
    const quantities = new Map(
      (latestQuote?.items ?? []).map((item) => [item.projectFileId, item.quantity])
    )

    // No active config for a technology leaves its parts unpriced (they go to
    // review) rather than leaving the project with no quote at all.
    const configs = { fdm: await findActiveFdmConfig() }

    // Lines staff priced by hand, by file - kept while the part is unchanged.
    const manualLines = new Map(
      (latestQuote?.items ?? [])
        .filter((item) => isManualSnapshot(item.pricingSnapshot))
        .map((item) => [item.projectFileId, item])
    )

    const pricedLines: { projectFile: ProjectFile; result: FdmPricingResult }[] = []
    const keptItems: ReturnType<typeof manualLineToItem>[] = []
    const unpriced: ProjectFile[] = []
    for (const projectFile of completed) {
      const line: QuoteLineRequest = {
        projectFile,
        quantity: quantities.get(projectFile.id) ?? DEFAULT_QUANTITY,
      }
      try {
        pricedLines.push({ projectFile, result: priceLine(project, line, configs) })
      } catch (error) {
        if (error instanceof UnpriceableLineError) {
          // e.g. an SLA file - no instant pricing. A price staff already set
          // still stands if the part hasn't changed; otherwise the part waits
          // for the customer to submit it for review.
          const manual = manualLines.get(projectFile.id)
          const snapshot = manual?.pricingSnapshot
          if (
            manual &&
            isManualSnapshot(snapshot) &&
            snapshot.technology === projectFile.technology &&
            snapshot.materialId === projectFile.materialId
          ) {
            keptItems.push(manualLineToItem(projectFile, snapshot, manual.quantity))
          } else {
            unpriced.push(projectFile)
            logger.info(
              {
                projectUuid: project.uuid,
                projectFileUuid: projectFile.uuid,
                error: error.message,
              },
              'A file needs review: it cannot be priced instantly'
            )
          }
          continue
        }
        throw error
      }
    }

    // A review the customer already submitted stays pending while any of the
    // parts they submitted still has no price; quantities for parts that
    // were since priced, removed or changed fall away.
    const previousRequest =
      latestQuote?.status === 'needs_review' &&
      latestQuote.reviewReason === 'manual_pricing_required'
        ? latestQuote.reviewRequest
        : null
    const stillPending = previousRequest
      ? unpriced.filter((file) => previousRequest.quantities[file.uuid] !== undefined)
      : []
    const review =
      previousRequest && stillPending.length
        ? {
            reason: 'manual_pricing_required' as const,
            request: {
              ...previousRequest,
              quantities: Object.fromEntries(
                stillPending.map((file) => [file.uuid, previousRequest.quantities[file.uuid]])
              ),
            },
          }
        : null

    // Written even with no priced line, so the customer gets a quote to
    // submit for review instead of a price that never arrives.
    const quote = await carryConfigurationForward(
      await persistQuote(project, pricedLines, {
        originQuoteId: lineageRoot ?? null,
        keptItems,
        review,
      }),
      latestQuote
    )

    logger.info(
      {
        projectUuid: project.uuid,
        quoteUuid: quote.uuid,
        revision: quote.revision,
        lineCount: pricedLines.length,
        skipped: projectFiles.length - pricedLines.length,
      },
      'Auto-generated an instant quote'
    )
    return quote
  } catch (error) {
    if (error instanceof PricingConfigurationError) {
      logger.error({ projectId, error: error.message }, 'Cannot auto-quote: pricing unavailable')
      return null
    }
    logger.error({ projectId, error: String(error) }, 'Auto-quoting failed')
    return null
  }
}

/**
 * A requote after a part change (material, technology, a part added or
 * removed) keeps the customer's shipping address, method and lead time from
 * the revision it replaces, with shipping, production time and tax worked out
 * again for the new lines - the same thing requantifyQuote does for a quantity
 * change - so checkout doesn't ask for those details a second time.
 *
 * Best effort: if the previous selection no longer works (e.g. the lead time
 * is now too short for a slower part) or tax can't be calculated, the new
 * revision stays unconfigured and checkout asks again.
 */
/** Held only because the customer submitted parts for staff to price - shipping still applies. */
function isAwaitingStaffPricing(quote: Quote): boolean {
  return quote.status === 'needs_review' && quote.reviewReason === 'manual_pricing_required'
}

async function carryConfigurationForward(quote: Quote, previous: Quote | null): Promise<Quote> {
  if (
    !previous ||
    !(quote.status === 'draft' || isAwaitingStaffPricing(quote)) ||
    (previous.status === 'needs_review' && !isAwaitingStaffPricing(previous)) ||
    previous.addressId === null ||
    previous.destinationCountry === null ||
    previous.shippingMethod === null ||
    previous.productionTimeBusinessDays === null
  ) {
    return quote
  }

  try {
    await previous.load('address')
    await quote.load('items')
    const pricing = await computeShippingProductionAndTax(
      previous.destinationCountry,
      previous.shippingMethod,
      previous.productionTimeBusinessDays,
      Number(quote.subtotal),
      quote.items,
      previous.address
    )
    quote.merge({
      addressId: previous.addressId,
      destinationCountry: previous.destinationCountry,
      shippingMethod: previous.shippingMethod,
      productionTimeBusinessDays: previous.productionTimeBusinessDays,
      shippingFeeAmount: pricing.shippingFeeAmount.toFixed(2),
      productionTimeFeeAmount: pricing.productionTimeFeeAmount.toFixed(2),
      tax: pricing.taxAmount.toFixed(2),
      total: pricing.total.toFixed(2),
      stripeTaxCalculationId: pricing.stripeTaxCalculationId,
    })
    await quote.save()
  } catch (error) {
    logger.warn(
      { quoteUuid: quote.uuid, error: String(error) },
      'Kept a requoted revision unconfigured: the previous shipping selection no longer applies'
    )
  }
  return quote
}

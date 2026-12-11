import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import AuditEvent from '#models/audit_event'
import type Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import { roundCurrency } from '#services/fdm_pricing_calculator'
import {
  computeShippingProductionAndTax,
  isLatestInLineage,
  manualLineToItem,
  unpricedFiles,
  type ManualPricingSnapshot,
} from '#services/quote_generation_service'

/**
 * Submitting an instant quote for review, and staff pricing it.
 *
 * Parts the pricing engine can't price (SLA/SLS, or any technology with no
 * active pricing configuration) have no line on the quote. The customer can't
 * check out while any are left (QuotesController#accept); they either remove
 * or switch them, or submit the quote for review with the quantity they want
 * of each. Staff then price each part by hand (priceReviewedQuote), which
 * writes a normal draft revision and emails the customer.
 */

export class QuoteReviewError extends Error {
  constructor(
    message: string,
    readonly status: 409 | 422
  ) {
    super(message)
  }
}

const IN_FLIGHT_STATUSES = ['pending', 'processing']

export async function submitQuoteForReview(
  project: Project,
  quote: Quote,
  input: { items: { projectFileUuid: string; quantity: number }[]; note?: string | null },
  actorUserId: number | null
): Promise<Quote> {
  if (quote.status === 'needs_review' && quote.reviewReason === 'manual_pricing_required') {
    throw new QuoteReviewError('This quote is already being reviewed', 409)
  }
  if (quote.status !== 'draft') {
    throw new QuoteReviewError('This quote can no longer be submitted for review', 409)
  }
  if (!(await isLatestInLineage(quote))) {
    throw new QuoteReviewError(
      'Your quote changed. Review the latest version before submitting.',
      409
    )
  }

  const measuring = await ProjectFile.query()
    .where('projectId', project.id)
    .whereIn('status', IN_FLIGHT_STATUSES)
    .first()
  if (measuring) {
    throw new QuoteReviewError('Wait until every part has finished measuring', 409)
  }

  const unpriced = await unpricedFiles(project.id)
  if (unpriced.length === 0) {
    throw new QuoteReviewError('Every part already has a price - there is nothing to review', 409)
  }

  const expected = new Set(unpriced.map((file) => file.uuid))
  const given = new Set(input.items.map((item) => item.projectFileUuid))
  if (expected.size !== given.size || [...expected].some((uuid) => !given.has(uuid))) {
    throw new QuoteReviewError(
      'Give a quantity for each part that needs review, and only those parts',
      422
    )
  }

  quote.merge({
    status: 'needs_review',
    reviewReason: 'manual_pricing_required',
    reviewRequest: {
      submittedAt: DateTime.now().toISO()!,
      quantities: Object.fromEntries(
        input.items.map((item) => [item.projectFileUuid, item.quantity])
      ),
      note: input.note?.trim() || null,
    },
  })
  await quote.save()

  await AuditEvent.create({
    entityType: 'quote',
    entityId: quote.id,
    eventType: 'updated',
    userId: actorUserId,
    payload: {
      action: 'submitted_for_review',
      projectUuid: project.uuid,
      quoteUuid: quote.uuid,
      projectFileUuids: [...given],
    },
  })

  return quote
}

/**
 * Staff price every part the customer submitted. Writes a new draft revision
 * holding the existing lines plus one hand-priced line per submitted part,
 * re-prices shipping, lead time and tax when the quote was already configured
 * (dropping that configuration if it no longer applies, as a requote does),
 * and retires the reviewed revision as superseded.
 */
export async function priceReviewedQuote(
  quote: Quote,
  lines: { projectFileUuid: string; unitPrice: number }[],
  actorUserId: number
): Promise<Quote> {
  if (quote.status !== 'needs_review' || quote.reviewReason !== 'manual_pricing_required') {
    throw new QuoteReviewError('This quote is not waiting for staff pricing', 409)
  }
  if (!(await isLatestInLineage(quote))) {
    throw new QuoteReviewError('A newer revision of this quote exists', 409)
  }
  const request = quote.reviewRequest
  if (!request) {
    throw new QuoteReviewError('This quote has no review request to price', 409)
  }

  const requested = Object.keys(request.quantities)
  const given = new Map(lines.map((line) => [line.projectFileUuid, line.unitPrice]))
  if (requested.length !== given.size || requested.some((uuid) => !given.has(uuid))) {
    throw new QuoteReviewError(
      'Give a unit price for each part the customer submitted, and only those parts',
      422
    )
  }

  const files = await ProjectFile.query()
    .where('projectId', quote.projectId!)
    .whereIn('uuid', requested)
  if (files.length !== requested.length) {
    throw new QuoteReviewError('A submitted part is no longer on the project', 409)
  }

  await quote.load('items')
  await quote.load('address')

  const pricedAt = DateTime.now().toISO()!
  const manualItems = files.map((file) => {
    const snapshot: ManualPricingSnapshot = {
      manual: true,
      technology: file.technology,
      materialId: file.materialId,
      unitPrice: roundCurrency(given.get(file.uuid)!).toFixed(2),
      pricedById: actorUserId,
      pricedAt,
    }
    return manualLineToItem(file, snapshot, request.quantities[file.uuid])
  })
  const keptItems = quote.items.map((item) => ({
    projectFileId: item.projectFileId,
    itemType: item.itemType,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    total: item.total,
    pricingConfigId: item.pricingConfigId,
    pricingSnapshot: item.pricingSnapshot,
  }))
  const subtotal = roundCurrency(
    [...keptItems, ...manualItems].reduce((sum, item) => sum + Number(item.total), 0)
  )

  const priced = await db.transaction(async (trx) => {
    const created = await Quote.create(
      {
        uuid: string.uuid(),
        projectId: quote.projectId,
        createdById: quote.createdById,
        originQuoteId: quote.originQuoteId ?? quote.id,
        revision: quote.revision + 1,
        subtotal: subtotal.toFixed(2),
        tax: '0.00',
        total: subtotal.toFixed(2),
        status: 'draft',
        reviewReason: null,
        reviewRequest: null,
        generatedBy: quote.generatedBy,
        addressId: null,
        destinationCountry: null,
        shippingMethod: null,
        shippingFeeAmount: null,
        productionTimeBusinessDays: null,
        productionTimeFeeAmount: null,
      },
      { client: trx }
    )
    await created.related('items').createMany([...keptItems, ...manualItems])

    quote.useTransaction(trx)
    quote.merge({
      status: 'rejected',
      rejectionReason: 'superseded',
      rejectedAt: DateTime.now(),
      supersededByQuoteId: created.id,
    })
    await quote.save()

    await AuditEvent.create(
      {
        entityType: 'quote',
        entityId: created.id,
        eventType: 'created',
        userId: actorUserId,
        payload: {
          action: 'priced_by_staff',
          reviewedQuoteUuid: quote.uuid,
          quoteUuid: created.uuid,
          lines: lines.map((line) => ({
            projectFileUuid: line.projectFileUuid,
            unitPrice: roundCurrency(line.unitPrice).toFixed(2),
          })),
        },
      },
      { client: trx }
    )
    return created
  })

  // Keep the customer's shipping and lead time when they still apply.
  if (
    quote.address &&
    quote.destinationCountry &&
    quote.shippingMethod &&
    quote.productionTimeBusinessDays !== null
  ) {
    try {
      await priced.load('items')
      const pricing = await computeShippingProductionAndTax(
        quote.destinationCountry,
        quote.shippingMethod,
        quote.productionTimeBusinessDays,
        subtotal,
        priced.items,
        quote.address
      )
      priced.merge({
        addressId: quote.addressId,
        destinationCountry: quote.destinationCountry,
        shippingMethod: quote.shippingMethod,
        productionTimeBusinessDays: quote.productionTimeBusinessDays,
        shippingFeeAmount: pricing.shippingFeeAmount.toFixed(2),
        productionTimeFeeAmount: pricing.productionTimeFeeAmount.toFixed(2),
        tax: pricing.taxAmount.toFixed(2),
        total: pricing.total.toFixed(2),
        stripeTaxCalculationId: pricing.stripeTaxCalculationId,
      })
      await priced.save()
    } catch (error) {
      logger.warn(
        { quoteUuid: priced.uuid, error: String(error) },
        'Kept a staff-priced quote unconfigured: its shipping selection no longer applies'
      )
    }
  }

  return priced
}

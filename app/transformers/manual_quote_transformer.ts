import { BaseTransformer } from '@adonisjs/core/transformers'
import type Quote from '#models/quote'
import { fromCents, toCents } from '#services/payout_calculation_service'
import { commissionRate, expectedPayoutCents } from '#services/manual_quote_service'

/**
 * A manual quote as its vendor sees it - including the commission and the
 * payout it works out to, which the customer never sees. A draft shows the
 * current commission rate; a sent quote its snapshot. Needs `items` (with
 * `projectFile` and `material`) preloaded.
 */
export default class ManualQuoteTransformer extends BaseTransformer<Quote> {
  toObject() {
    const quote = this.resource
    const rate = quote.commissionRate ?? commissionRate()
    const lines = quote.items
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((item) => ({
        lineKind: item.lineKind,
        description: item.description,
        quantity: item.quantity,
        unitPrice: fromCents(toCents(item.unitPrice)),
        total: fromCents(toCents(item.total)),
        projectFileUuid: item.projectFile?.uuid ?? null,
        material: item.material ? { uuid: item.material.uuid, name: item.material.name } : null,
      }))
    const payoutCents = expectedPayoutCents(
      lines.map((line) => ({ lineKind: line.lineKind, totalCents: toCents(line.total) })),
      rate
    )

    return {
      uuid: quote.uuid,
      revision: quote.revision,
      status: quote.status,
      // 'moderation': held for a person; 'moderation_blocked': a moderator
      // sent it back - edit the text and send again.
      reviewReason: quote.reviewReason,
      rejectionReason: quote.rejectionReason,
      notes: quote.notes,
      quotedDestination: {
        country: quote.quotedDestinationCountry,
        postalCode: quote.quotedDestinationPostalCode,
      },
      subtotal: fromCents(toCents(quote.subtotal)),
      shipping: fromCents(toCents(quote.shippingFeeAmount)),
      tax: fromCents(toCents(quote.tax)),
      total: fromCents(toCents(quote.total)),
      commissionRate: Number(rate).toFixed(2),
      expectedPayout: fromCents(payoutCents),
      lines,
      sentAt: quote.sentAt,
      expiresAt: quote.expiresAt,
      rejectedAt: quote.rejectedAt,
      createdAt: quote.createdAt,
      updatedAt: quote.updatedAt,
    }
  }
}

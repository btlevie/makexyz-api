import { QuoteSchema } from '#database/schema'
import { belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Address from '#models/address'
import Project from '#models/project'
import QuoteFee from '#models/quote_fee'
import QuoteItem from '#models/quote_item'
import Vendor from '#models/vendor'

/** What the customer sent when submitting a quote for review (quotes.review_request). */
export type QuoteReviewRequest = {
  submittedAt: string
  quantities: Record<string, number>
  note: string | null
}

export default class Quote extends QuoteSchema {
  /**
   * JSON, normalized both ways - Postgres jsonb comes back parsed, SQLite
   * (tests) as a string. Same approach as QuoteItem.pricingSnapshot.
   */
  @column({
    prepare: (value: unknown) =>
      value === null || value === undefined ? value : JSON.stringify(value),
    consume: (value: unknown) =>
      typeof value === 'string' ? (value === '' ? null : JSON.parse(value)) : (value ?? null),
  })
  declare reviewRequest: QuoteReviewRequest | null

  @belongsTo(() => Project)
  declare project: BelongsTo<typeof Project>

  @hasMany(() => QuoteItem)
  declare items: HasMany<typeof QuoteItem>

  @hasMany(() => QuoteFee)
  declare fees: HasMany<typeof QuoteFee>

  @belongsTo(() => Address)
  declare address: BelongsTo<typeof Address>

  /** Manual quotes: the vendor who wrote it (manual_quote_service.ts). */
  @belongsTo(() => Vendor)
  declare vendor: BelongsTo<typeof Vendor>

  /** The lineage root - this quote itself when originQuoteId is null. */
  get lineageRootId(): number {
    return this.originQuoteId ?? this.id
  }
}

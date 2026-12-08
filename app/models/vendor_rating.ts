import { VendorRatingSchema } from '#database/schema'
import { belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Customer from '#models/customer'
import Order from '#models/order'
import Vendor from '#models/vendor'

/** Postgres returns a parsed object for JSON columns, SQLite (tests) a string - same as ModerationEvaluation. */
const jsonColumn = {
  prepare: (value: unknown) =>
    value === null || value === undefined ? value : JSON.stringify(value),
  consume: (value: unknown) =>
    typeof value === 'string' ? (value === '' ? null : JSON.parse(value)) : (value ?? null),
}

/** A customer's rating of a vendor after a delivered order - see vendor_rating_service.ts. */
export default class VendorRating extends VendorRatingSchema {
  /** Legacy imports: the old customer/order references. */
  @column(jsonColumn)
  declare legacyDetails: { customerRef?: string | null; orderRef?: string | null } | null

  @belongsTo(() => Vendor)
  declare vendor: BelongsTo<typeof Vendor>

  @belongsTo(() => Order)
  declare order: BelongsTo<typeof Order>

  @belongsTo(() => Customer)
  declare customer: BelongsTo<typeof Customer>
}

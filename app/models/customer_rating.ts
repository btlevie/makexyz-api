import { CustomerRatingSchema } from '#database/schema'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Customer from '#models/customer'
import Order from '#models/order'
import Vendor from '#models/vendor'

/** A vendor's private rating of a customer - staff and that vendor only (vendor_rating_service.ts). */
export default class CustomerRating extends CustomerRatingSchema {
  @belongsTo(() => Order)
  declare order: BelongsTo<typeof Order>

  @belongsTo(() => Vendor)
  declare vendor: BelongsTo<typeof Vendor>

  @belongsTo(() => Customer)
  declare customer: BelongsTo<typeof Customer>
}

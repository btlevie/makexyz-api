import type { HttpContext } from '@adonisjs/core/http'
import { activeCustomerOf } from '#services/identity_service'
import Order from '#models/order'
import OrderTransformer from '#transformers/order_transformer'

/** Most recent orders returned; only bounds the query. */
const LIMIT = 100

export default class AccountOrdersController {
  /**
   * The signed-in customer's orders, newest first, for their dashboard.
   * No customer record means no orders: an empty list, not a 404.
   */
  async index(ctx: HttpContext) {
    const { serialize } = ctx
    const user = ctx.auth.getUserOrFail()
    const customer = await activeCustomerOf(user.id)
    if (!customer) {
      return await serialize(OrderTransformer.transform([] as Order[]))
    }

    const orders = await Order.query()
      .where('customerId', customer.id)
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .limit(LIMIT)
      .preload('items')
      .preload('address')
      .preload('shipments')
      .preload('project')

    return await serialize(OrderTransformer.transform(orders))
  }
}

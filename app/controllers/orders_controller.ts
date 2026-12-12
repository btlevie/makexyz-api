import type { HttpContext } from '@adonisjs/core/http'
import Order from '#models/order'
import OrderTransformer from '#transformers/order_transformer'
import { resolveProjectAsAdminVendorOrOwner } from '#services/project_grant_service'

export default class OrdersController {
  /**
   * Every order for a project - a receipt/status check after checkout.
   * Public, same grant/customer/admin/vendor authorization as the quote and
   * checkout endpoints. A project used to drive at most one checkout flow,
   * but an admin-split quote now produces independent quote lineages that
   * each check out into their own order, so this returns all of them
   * (oldest first) rather than assuming just one.
   */
  async show(ctx: HttpContext) {
    const { params, response, serialize } = ctx

    const project = await resolveProjectAsAdminVendorOrOwner(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }

    const orders = await Order.query()
      .where('projectId', project.id)
      .orderBy('createdAt', 'asc')
      .preload('items')
      .preload('address')
      .preload('shipments')
      .preload('project')
      .preload('quote')

    return await serialize(OrderTransformer.transform(orders))
  }

  /**
   * One order by its number - the customer's order page (`/order/ORD-…`).
   * Same access as `show`, checked on the order's project: grant, owning
   * customer, an admin or a vendor. A 404 for an unknown number and for someone else's
   * order alike, so it never confirms another customer's order exists.
   */
  async showByNumber(ctx: HttpContext) {
    const { params, response, serialize } = ctx
    const order = await Order.query()
      .where('orderNumber', String(params.orderNumber).toUpperCase())
      .preload('project')
      .first()
    if (!order?.project) {
      return response.notFound({ error: 'Order not found' })
    }
    const project = await resolveProjectAsAdminVendorOrOwner(ctx, order.project.uuid)
    if (!project || project.id !== order.projectId) {
      return response.notFound({ error: 'Order not found' })
    }

    await order.load((loader) => {
      loader.load('items').load('address').load('shipments')
    })
    return await serialize(OrderTransformer.transform(order))
  }
}

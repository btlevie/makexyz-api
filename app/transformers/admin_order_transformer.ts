import { BaseTransformer } from '@adonisjs/core/transformers'
import type Order from '#models/order'

/**
 * An order as a row in the admin orders list. Expects `customer` (with its
 * `user`) and `vendor` preloaded. The customer's email is their own
 * checkout email, else their account's.
 */
export default class AdminOrderTransformer extends BaseTransformer<Order> {
  toObject() {
    const order = this.resource
    const customer = order.customer
    const name = customer ? [customer.firstName, customer.lastName].filter(Boolean).join(' ') : ''
    return {
      uuid: order.uuid,
      orderNumber: order.orderNumber,
      status: order.status,
      routingStage: order.routingStage,
      total: order.total,
      createdAt: order.createdAt,
      shippedAt: order.shippedAt,
      deliveredAt: order.deliveredAt,
      customer: customer
        ? {
            uuid: customer.uuid,
            email: customer.email ?? customer.user?.email ?? null,
            name: name || customer.user?.fullName || null,
            userUuid: customer.user?.uuid ?? null,
          }
        : null,
      vendor: order.vendor
        ? { uuid: order.vendor.uuid, displayName: order.vendor.displayName }
        : null,
    }
  }
}

import { BaseTransformer } from '@adonisjs/core/transformers'
import type OrderRoutingConfig from '#models/order_routing_config'

/** An order-routing version. Expects `createdBy` preloaded. */
export default class AdminOrderRoutingConfigTransformer extends BaseTransformer<OrderRoutingConfig> {
  toObject() {
    const config = this.resource
    return {
      version: config.version,
      name: config.name,
      notes: config.notes,
      isActive: config.isActive,
      activatedAt: config.activatedAt ?? null,
      editable: !config.activatedAt,
      createdAt: config.createdAt,
      createdBy: config.createdBy
        ? { fullName: config.createdBy.fullName, email: config.createdBy.email }
        : null,
      preferredWindowHours: config.preferredWindowHours,
    }
  }
}

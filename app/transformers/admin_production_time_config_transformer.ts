import { BaseTransformer } from '@adonisjs/core/transformers'
import type ProductionTimeConfig from '#models/production_time_config'
import { productionTimeTierFees } from '#services/config_admin_service'

/** A production-time (rush) version, with the fee each tier comes to. Expects `tiers` and `createdBy` preloaded. */
export default class AdminProductionTimeConfigTransformer extends BaseTransformer<ProductionTimeConfig> {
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
      standardBusinessDays: config.standardBusinessDays,
      baseFee: String(config.baseFee),
      growthRate: String(config.growthRate),
      tierBusinessDays: config.tiers.map((tier) => tier.businessDays).sort((a, b) => b - a),
      /** null when the version is invalid (it can't be activated then). */
      tierFees: productionTimeTierFees(config),
    }
  }
}

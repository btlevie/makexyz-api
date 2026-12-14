import { BaseTransformer } from '@adonisjs/core/transformers'
import type PricingConfig from '#models/pricing_config'
import { FDM_VALUE_FIELDS } from '#services/config_admin_service'

/**
 * A pricing version for the admin portal. Expects `fdmValues` and `createdBy`
 * preloaded. Values are the stored decimal strings. `editable` is false once
 * the version has ever been live (config_admin_service.ts).
 */
export default class AdminPricingConfigTransformer extends BaseTransformer<PricingConfig> {
  toObject() {
    const config = this.resource
    const values = config.fdmValues
    return {
      technology: config.technology,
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
      values: values
        ? Object.fromEntries(FDM_VALUE_FIELDS.map((field) => [field, String(values[field])]))
        : null,
    }
  }
}

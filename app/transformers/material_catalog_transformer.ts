import { BaseTransformer } from '@adonisjs/core/transformers'
import type { MaterialCatalogGroup } from '#services/material_service'

/**
 * Deliberately omits trueCostPerGram and densityGPerCm3 - those are internal
 * pricing inputs, and this endpoint is public.
 */
export default class MaterialCatalogTransformer extends BaseTransformer<MaterialCatalogGroup> {
  async toObject() {
    return {
      technology: this.resource.technology,
      // Whether the technology has an active pricing configuration. False means
      // the customer submits its parts for review and staff price them; a part
      // that still can't be priced when true goes to review the same way.
      instantPricing: this.resource.instantPricing,
      materials: this.resource.materials.map((material) => ({
        uuid: material.uuid,
        name: material.name,
        description: material.description,
        isDefault: material.isDefault,
        colors: material.colors.map((color) => ({
          uuid: color.uuid,
          name: color.name,
          hex: color.hex,
          isDefault: color.isDefault,
        })),
      })),
    }
  }
}

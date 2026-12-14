import { BaseTransformer } from '@adonisjs/core/transformers'
import type Material from '#models/material'

/**
 * A material with its internal pricing inputs, for admins only - the public
 * catalog (material_catalog_transformer.ts) leaves these out. Expects
 * `colors` preloaded.
 */
export default class AdminMaterialTransformer extends BaseTransformer<Material> {
  toObject() {
    const material = this.resource
    return {
      uuid: material.uuid,
      name: material.name,
      description: material.description,
      technology: material.technology,
      isDefault: material.isDefault,
      trueCostPerGram: material.trueCostPerGram === null ? null : String(material.trueCostPerGram),
      densityGPerCm3: material.densityGPerCm3 === null ? null : String(material.densityGPerCm3),
      colors: material.colors.map((color) => ({
        uuid: color.uuid,
        name: color.name,
        hex: color.hex,
        isDefault: color.isDefault,
      })),
    }
  }
}

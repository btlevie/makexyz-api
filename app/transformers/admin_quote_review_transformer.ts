import { BaseTransformer } from '@adonisjs/core/transformers'
import ProjectFile from '#models/project_file'
import type Quote from '#models/quote'

/**
 * Not QuoteTransformer's shape - admin needs each item's technology and
 * ProjectFile uuid to decide how to split, which the customer-facing
 * transformer doesn't expose. A quote submitted for pricing
 * ('manual_pricing_required') also lists the parts to price, with what's
 * needed to price them (POST admin/quotes/:uuid/price).
 */
export default class AdminQuoteReviewTransformer extends BaseTransformer<Quote> {
  async toObject() {
    const request = this.resource.reviewRequest
    const uuids = Object.keys(request?.quantities ?? {})
    const files = uuids.length
      ? await ProjectFile.query()
          .where('projectId', this.resource.projectId!)
          .whereIn('uuid', uuids)
          .preload('material')
          .preload('color')
      : []

    return {
      uuid: this.resource.uuid,
      reviewReason: this.resource.reviewReason,
      createdAt: this.resource.createdAt,
      items: this.resource.items.map((item) => ({
        projectFileUuid: item.projectFile?.uuid ?? null,
        technology: item.projectFile?.technology ?? null,
        description: item.description,
      })),
      reviewRequest: request
        ? {
            submittedAt: request.submittedAt,
            note: request.note,
            parts: files.map((file) => ({
              projectFileUuid: file.uuid,
              originalName: file.originalName,
              quantity: request.quantities[file.uuid],
              technology: file.technology,
              material: file.material?.name ?? null,
              color: file.color?.name ?? null,
              volume: file.volume,
              dimensionsMm: { x: file.x, y: file.y, z: file.z },
              surfaceAreaMm2: file.surfaceAreaMm2,
              modelMaterialGrams: file.modelMaterialGrams,
              supportMaterialGrams: file.supportMaterialGrams,
              printTimeEstimatedSeconds: file.printTimeEstimatedSeconds,
            })),
          }
        : null,
    }
  }
}

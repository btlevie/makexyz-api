import vine from '@vinejs/vine'

export const splitQuoteValidator = vine.create({
  groups: vine
    .array(
      vine.object({
        projectFileUuids: vine.array(vine.string().uuid()).minLength(1),
      })
    )
    .minLength(2),
})

/** Staff pricing the parts a customer submitted for review - USD per unit. */
export const priceReviewedQuoteValidator = vine.create({
  lines: vine
    .array(
      vine.object({
        projectFileUuid: vine.string().uuid(),
        unitPrice: vine.number().min(0.01).max(1_000_000),
      })
    )
    .minLength(1)
    .distinct('projectFileUuid'),
})

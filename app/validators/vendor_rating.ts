import vine from '@vinejs/vine'
import vendorSearchConfig from '#config/vendor_search'

const stars = () => vine.number().withoutDecimals().min(1).max(5)

/** POST /v1/orders/:uuid/rating */
export const createRatingValidator = vine.create({
  stars: stars(),
  body: vine
    .string()
    .trim()
    .maxLength(vendorSearchConfig.ratings.maxBodyLength)
    .nullable()
    .optional(),
})

/** PATCH /v1/orders/:uuid/rating - within the edit window. */
export const updateRatingValidator = vine.create({
  stars: stars().optional(),
  body: vine
    .string()
    .trim()
    .maxLength(vendorSearchConfig.ratings.maxBodyLength)
    .nullable()
    .optional(),
})

/** POST /v1/ratings/orders/:uuid (signed guest link) - stars only. */
export const guestRatingValidator = vine.create({
  stars: stars(),
})

/** POST /v1/vendor/ratings/:uuid/reply */
export const ratingReplyValidator = vine.create({
  reply: vine.string().trim().minLength(1).maxLength(1000),
})

/** POST /v1/vendor/ratings/:uuid/report */
export const ratingReportValidator = vine.create({
  reason: vine.string().trim().minLength(3).maxLength(500),
})

/** POST /v1/vendor/orders/:uuid/customer-rating - private to staff and this vendor. */
export const customerRatingValidator = vine.create({
  stars: stars(),
  note: vine.string().trim().maxLength(1000).nullable().optional(),
})

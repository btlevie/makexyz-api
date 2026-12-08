import { BaseTransformer } from '@adonisjs/core/transformers'
import vendorSearchConfig from '#config/vendor_search'
import type VendorRating from '#models/vendor_rating'

export type RatingView = 'public' | 'customer' | 'vendor'

/** "Sam C." - first name and last initial, the only reviewer identity ever shown. */
function reviewerName(rating: VendorRating): string | null {
  if (rating.source === 'legacy') return rating.reviewerName
  const customer = rating.customer
  if (!customer?.firstName) return null
  const initial = customer.lastName?.trim()[0]
  return initial
    ? `${customer.firstName.trim()} ${initial.toUpperCase()}.`
    : customer.firstName.trim()
}

/**
 * A rating for one of three audiences:
 * - public (a vendor's profile): stars always; the text only when it's public
 *   (a manual order) and approved; the reviewer as first name + initial on a
 *   manual order; the vendor's reply once approved.
 * - vendor (their own ratings): the same, plus their reply's moderation
 *   status - an instant-quote order's text stays staff-only, even to them.
 * - customer (their own rating): their text and its moderation status, and
 *   until when they can edit it.
 * Needs `customer` preloaded for the reviewer name.
 */
export default class VendorRatingTransformer extends BaseTransformer<{
  rating: VendorRating
  view: RatingView
}> {
  toObject() {
    const { rating, view } = this.resource
    const publicBody =
      rating.bodyVisibility === 'public' && rating.bodyStatus === 'approved' ? rating.body : null
    const publicReply = rating.vendorReplyStatus === 'approved' ? rating.vendorReply : null
    const base = {
      uuid: rating.uuid,
      stars: rating.stars,
      ratedAt: rating.ratedAt,
      editedAt: rating.editedAt,
      source: rating.source,
    }

    if (view === 'customer') {
      return {
        ...base,
        body: rating.body,
        bodyStatus: rating.bodyStatus,
        bodyVisibility: rating.bodyVisibility,
        editableUntil:
          rating.source === 'order'
            ? rating.ratedAt.plus({ days: vendorSearchConfig.ratings.editDays })
            : null,
        vendorReply: publicReply,
      }
    }

    const reviewer = rating.bodyVisibility === 'public' ? reviewerName(rating) : null
    if (view === 'vendor') {
      return {
        ...base,
        reviewer,
        body: publicBody,
        status: rating.status,
        vendorReply: rating.vendorReply,
        vendorReplyStatus: rating.vendorReplyStatus,
        vendorRepliedAt: rating.vendorRepliedAt,
      }
    }
    return {
      ...base,
      reviewer,
      body: publicBody,
      vendorReply: publicReply,
      vendorRepliedAt: publicReply ? rating.vendorRepliedAt : null,
    }
  }
}

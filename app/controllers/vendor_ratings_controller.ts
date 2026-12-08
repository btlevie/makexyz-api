import type { HttpContext } from '@adonisjs/core/http'
import Order from '#models/order'
import VendorRating from '#models/vendor_rating'
import { resolveVendor } from '#services/vendor_onboarding_service'
import { findListedBySlug } from '#services/vendor_profile_service'
import {
  editRating,
  findOrderForCustomer,
  GUEST_RATING_SIGNATURE_PURPOSE,
  listPublicRatings,
  rateCustomer,
  RatingBlockedError,
  RatingError,
  replyToRating,
  reportRating,
  submitRating,
} from '#services/vendor_rating_service'
import VendorRatingTransformer, { type RatingView } from '#transformers/vendor_rating_transformer'
import {
  createRatingValidator,
  customerRatingValidator,
  guestRatingValidator,
  ratingReplyValidator,
  ratingReportValidator,
  updateRatingValidator,
} from '#validators/vendor_rating'

/** A RatingError / RatingBlockedError as its response, through the named helpers. */
function ratingErrorResponse(response: HttpContext['response'], error: unknown) {
  if (error instanceof RatingBlockedError) {
    return response.unprocessableEntity({ error: error.reason, code: 'moderation_blocked' })
  }
  if (error instanceof RatingError) {
    const body = { error: error.message }
    if (error.status === 404) return response.notFound(body)
    if (error.status === 403) return response.forbidden(body)
    if (error.status === 422) return response.unprocessableEntity(body)
    return response.conflict(body)
  }
  throw error
}

async function present(rating: VendorRating, view: RatingView) {
  await rating.load('customer')
  return VendorRatingTransformer.transform({ rating, view })
}

/**
 * Vendor ratings (docs/plans/manual_quotes.md, 2b): the customer rating a
 * delivered order (or a guest through a signed email link), the public list
 * on a vendor's profile, and the vendor's reply, report and private rating
 * of the customer. See vendor_rating_service.ts.
 */
export default class VendorRatingsController {
  /** GET /v1/orders/:uuid/rating - the customer's own rating of their order. */
  async show(ctx: HttpContext) {
    try {
      const order = await findOrderForCustomer(ctx.params.uuid, ctx.auth.getUserOrFail())
      const rating = await VendorRating.findBy('orderId', order.id)
      if (!rating) return ctx.response.notFound({ error: 'Not rated yet' })
      return await ctx.serialize(await present(rating, 'customer'))
    } catch (error) {
      return ratingErrorResponse(ctx.response, error)
    }
  }

  /** POST /v1/orders/:uuid/rating */
  async store(ctx: HttpContext) {
    const input = await ctx.request.validateUsing(createRatingValidator)
    try {
      const order = await findOrderForCustomer(ctx.params.uuid, ctx.auth.getUserOrFail())
      const rating = await submitRating(order, input)
      ctx.response.status(201)
      return await ctx.serialize(await present(rating, 'customer'))
    } catch (error) {
      return ratingErrorResponse(ctx.response, error)
    }
  }

  /** PATCH /v1/orders/:uuid/rating */
  async update(ctx: HttpContext) {
    const input = await ctx.request.validateUsing(updateRatingValidator)
    try {
      const order = await findOrderForCustomer(ctx.params.uuid, ctx.auth.getUserOrFail())
      const rating = await VendorRating.findBy('orderId', order.id)
      if (!rating) return ctx.response.notFound({ error: 'Not rated yet' })
      await editRating(rating, input)
      return await ctx.serialize(await present(rating, 'customer'))
    } catch (error) {
      return ratingErrorResponse(ctx.response, error)
    }
  }

  /**
   * POST /v1/ratings/orders/:uuid - a guest's star rating through the signed
   * link in their rating-request email (no account, no text).
   */
  async storeGuest(ctx: HttpContext) {
    if (!ctx.request.hasValidSignature(GUEST_RATING_SIGNATURE_PURPOSE)) {
      return ctx.response.forbidden({ error: 'This link is invalid or has expired' })
    }
    const { stars } = await ctx.request.validateUsing(guestRatingValidator)
    const order = await Order.findBy('uuid', ctx.params.uuid)
    if (!order) return ctx.response.notFound({ error: 'Order not found' })
    try {
      const rating = await submitRating(order, { stars }, { guest: true })
      ctx.response.status(201)
      return await ctx.serialize({ uuid: rating.uuid, stars: rating.stars })
    } catch (error) {
      return ratingErrorResponse(ctx.response, error)
    }
  }

  /** GET /v1/vendors/:slug/ratings - a listed vendor's visible ratings. */
  async index(ctx: HttpContext) {
    const vendor = await findListedBySlug(String(ctx.params.slug).toLowerCase())
    if (!vendor) return ctx.response.notFound({ error: 'Vendor not found' })
    const ratings = await listPublicRatings(vendor)
    return await ctx.serialize({
      summary: {
        average: vendor.ratingAverage === null ? null : Number(vendor.ratingAverage),
        count: vendor.ratingCount,
      },
      ratings: VendorRatingTransformer.transform(
        ratings.map((rating) => ({ rating, view: 'public' as const }))
      ),
    })
  }

  /** GET /v1/vendor/ratings - the vendor's own ratings, hidden ones included. */
  async vendorIndex(ctx: HttpContext) {
    const vendor = await resolveVendor(ctx)
    if (!vendor) return ctx.response.forbidden({ error: 'No vendor record for this account' })
    const ratings = await VendorRating.query()
      .where('vendorId', vendor.id)
      .preload('customer')
      .orderBy('ratedAt', 'desc')
      .limit(200)
    return await ctx.serialize(
      VendorRatingTransformer.transform(
        ratings.map((rating) => ({ rating, view: 'vendor' as const }))
      )
    )
  }

  async reply(ctx: HttpContext) {
    const vendor = await resolveVendor(ctx)
    if (!vendor) return ctx.response.forbidden({ error: 'No vendor record for this account' })
    const { reply } = await ctx.request.validateUsing(ratingReplyValidator)
    try {
      const rating = await replyToRating(vendor, ctx.params.uuid, reply)
      return await ctx.serialize(await present(rating, 'vendor'))
    } catch (error) {
      return ratingErrorResponse(ctx.response, error)
    }
  }

  async report(ctx: HttpContext) {
    const vendor = await resolveVendor(ctx)
    if (!vendor) return ctx.response.forbidden({ error: 'No vendor record for this account' })
    const { reason } = await ctx.request.validateUsing(ratingReportValidator)
    try {
      await reportRating(vendor, ctx.params.uuid, reason)
      return ctx.response.noContent()
    } catch (error) {
      return ratingErrorResponse(ctx.response, error)
    }
  }

  /** POST /v1/vendor/orders/:uuid/customer-rating - private to staff and this vendor. */
  async rateCustomer(ctx: HttpContext) {
    const vendor = await resolveVendor(ctx)
    if (!vendor) return ctx.response.forbidden({ error: 'No vendor record for this account' })
    const input = await ctx.request.validateUsing(customerRatingValidator)
    const order = await Order.findBy('uuid', ctx.params.uuid)
    if (!order || order.vendorId !== vendor.id) {
      return ctx.response.notFound({ error: 'Order not found' })
    }
    try {
      const rating = await rateCustomer(order, vendor, input)
      ctx.response.status(201)
      return await ctx.serialize({
        orderUuid: order.uuid,
        stars: rating.stars,
        note: rating.note,
        createdAt: rating.createdAt,
      })
    } catch (error) {
      return ratingErrorResponse(ctx.response, error)
    }
  }
}

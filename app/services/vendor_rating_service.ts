/**
 * Vendor ratings (docs/plans/manual_quotes.md, 2b).
 *
 * - **Who and when.** The order's customer rates its vendor once the order is
 *   `delivered` - in either flow - once per order, within 60 days of
 *   delivery, editable for 14 days. A refunded or cancelled order can't be
 *   rated (it isn't `delivered`).
 * - **What.** 1-5 stars and optional text. The text is moderated before it's
 *   shown (contact details, links, advertising, prohibited items, abuse); a
 *   block refuses the rating with the reason. On an **instant-quote order**
 *   the text is staff-only feedback - never public, and never shown to the
 *   vendor - because the customer never learned who made the part. On a
 *   manual order it's public, with the customer's first name and last
 *   initial.
 * - **The vendor side.** One moderated public reply per rating, and a report,
 *   which opens a moderation case; a moderator blocking a report hides the
 *   rating, which takes it out of the aggregate.
 * - **Aggregate.** vendors.rating_count / rating_average are recomputed in the
 *   same transaction as any insert, edit or hide, so search reads one row.
 * - **Requests.** A daily job emails the customer 3, 7 and 14 days after
 *   delivery until they rate. Guests (no account) get a signed, expiring
 *   link that takes stars only.
 * - **Vendor rates customer.** After delivery, once per order: private stars
 *   and a note, for staff and that vendor only. Low ratings from several
 *   vendors open a behavioral case.
 * - **Integrity.** A burst of 5-star ratings on one vendor from new accounts
 *   opens a case. (Matching customers' card fingerprints to the vendor's, as
 *   the plan suggests "where available", isn't possible yet - no
 *   fingerprints are stored.)
 */
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import { signedUrlFor } from '@adonisjs/core/services/url_builder'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import vendorSearchConfig from '#config/vendor_search'
import env from '#start/env'
import RatingRequestNotification from '#mails/rating_request_notification'
import Customer from '#models/customer'
import CustomerRating from '#models/customer_rating'
import ModerationCase from '#models/moderation_case'
import Order from '#models/order'
import Project from '#models/project'
import User from '#models/user'
import Vendor from '#models/vendor'
import VendorRating from '#models/vendor_rating'
import { moderateContent } from '#services/content_moderation_service'
import { activeCustomerOf, isSameParty, isSamePartyById } from '#services/identity_service'

const config = vendorSearchConfig.ratings

/** Signature purpose for the guest rating route - request.hasValidSignature(GUEST_RATING_SIGNATURE_PURPOSE). */
export const GUEST_RATING_SIGNATURE_PURPOSE = 'guest_rating'
const GUEST_RATING_LINK_TTL = `${config.windowDays} days`

export class RatingError extends Error {
  constructor(
    message: string,
    readonly status: 403 | 404 | 409 | 422 = 409
  ) {
    super(message)
    this.name = 'RatingError'
  }
}

/** The text was refused by moderation - nothing was saved. */
export class RatingBlockedError extends Error {
  constructor(readonly reason: string) {
    super(reason)
    this.name = 'RatingBlockedError'
  }
}

type RatingPart = 'body' | 'reply' | 'report'

/* ------------------------------------------------------------------------ */
/* Aggregate                                                                  */
/* ------------------------------------------------------------------------ */

/** Recomputes vendors.rating_count / rating_average from its visible ratings. */
export async function recomputeVendorAggregate(vendorId: number, trx?: TransactionClientContract) {
  const result = await db
    .from('vendor_ratings')
    .if(trx, (query) => query.useTransaction(trx!))
    .where('vendor_id', vendorId)
    .where('status', 'visible')
    .count('* as total')
    .avg('stars as average')
    .first()
  const count = Number(result?.total ?? 0)
  const average = count > 0 ? Number(result?.average ?? 0).toFixed(2) : null
  await Vendor.query(trx ? { client: trx } : {})
    .where('id', vendorId)
    .update({ rating_count: count, rating_average: average })
}

/* ------------------------------------------------------------------------ */
/* The customer's rating                                                      */
/* ------------------------------------------------------------------------ */

async function isManualOrder(order: Order): Promise<boolean> {
  if (!order.projectId) return false
  const project = await Project.find(order.projectId)
  return project?.source === 'manual'
}

/** Why this order can't be rated now, or null. */
export function ratingWindowProblem(order: Order, now = DateTime.now()): string | null {
  if (order.status !== 'delivered' || !order.deliveredAt) {
    return 'An order can be rated once it has been delivered.'
  }
  if (order.deliveredAt < now.minus({ days: config.windowDays })) {
    return `Orders can be rated for ${config.windowDays} days after delivery.`
  }
  return null
}

/** Closes open moderation cases about one part of a rating (its body, after an edit). */
async function supersedePartCases(rating: VendorRating, part: RatingPart) {
  const open = await ModerationCase.query()
    .where('subjectType', 'vendor_rating')
    .where('subjectId', rating.id)
    .whereNot('status', 'resolved')
  for (const moderationCase of open) {
    if ((moderationCase.details as any)?.part !== part) continue
    moderationCase.merge({
      status: 'resolved',
      resolution: 'no_action',
      resolvedAt: DateTime.now(),
      patternNote: 'Superseded: the text was edited before review',
    })
    await moderationCase.save()
  }
}

async function moderateBody(rating: VendorRating, body: string, customerId: number) {
  const result = await moderateContent({ type: 'vendor_rating', id: rating.id, customerId }, body, {
    senderRole: 'customer',
    supersede: false,
    caseDetails: { part: 'body' },
  })
  if (result.status === 'blocked') throw new RatingBlockedError(result.reason!)
  return result.status
}

export interface RatingInput {
  stars: number
  body?: string | null
}

/**
 * The order's customer rates its vendor. `guest` (the signed email link)
 * takes stars only. Throws RatingBlockedError if the text is refused - in
 * which case nothing is kept.
 */
export async function submitRating(
  order: Order,
  input: RatingInput,
  options: { guest?: boolean } = {}
): Promise<VendorRating> {
  const problem = ratingWindowProblem(order)
  if (problem) throw new RatingError(problem, 422)
  if (!order.vendorId || !order.customerId) throw new RatingError('This order has no vendor.', 422)
  // Never a rating of your own vendor (identity_service.ts#isSameParty).
  if (await isSamePartyById({ customerId: order.customerId, vendorId: order.vendorId })) {
    throw new RatingError("You can't rate your own vendor account.", 422)
  }
  if (await VendorRating.findBy('orderId', order.id)) {
    throw new RatingError('This order has already been rated - you can edit that rating.', 409)
  }
  const body = options.guest ? null : input.body?.trim() || null
  const manual = await isManualOrder(order)
  const now = DateTime.now()

  const rating = await db.transaction(async (trx) => {
    const created = await VendorRating.create(
      {
        uuid: string.uuid(),
        vendorId: order.vendorId!,
        orderId: order.id,
        customerId: order.customerId,
        stars: input.stars,
        body: null,
        bodyVisibility: manual ? 'public' : 'staff_only',
        bodyStatus: null,
        status: 'visible',
        source: 'order',
        ratedAt: now,
      },
      { client: trx }
    )
    await recomputeVendorAggregate(order.vendorId!, trx)
    return created
  })

  if (body) {
    try {
      const status = await moderateBody(rating, body, order.customerId)
      rating.merge({ body, bodyStatus: status })
      await rating.save()
    } catch (error) {
      if (error instanceof RatingBlockedError) {
        // The customer meant stars and text together - keep neither.
        await rating.delete()
        await recomputeVendorAggregate(order.vendorId)
      }
      throw error
    }
  }

  await flagRatingBurst(order.vendorId)
  return rating
}

/** The customer edits their rating within `editDays` of giving it. */
export async function editRating(
  rating: VendorRating,
  input: Partial<RatingInput>
): Promise<VendorRating> {
  if (rating.source !== 'order') throw new RatingError('This rating can no longer be changed.')
  if (rating.ratedAt < DateTime.now().minus({ days: config.editDays })) {
    throw new RatingError(`Ratings can be edited for ${config.editDays} days.`)
  }
  const body = input.body === undefined ? undefined : input.body?.trim() || null
  let bodyStatus = rating.bodyStatus
  if (body !== undefined && body !== rating.body) {
    await supersedePartCases(rating, 'body')
    bodyStatus = body ? await moderateBody(rating, body, rating.customerId!) : null
  }
  await db.transaction(async (trx) => {
    rating.useTransaction(trx)
    if (input.stars !== undefined) rating.stars = input.stars
    if (body !== undefined) rating.merge({ body, bodyStatus })
    rating.editedAt = DateTime.now()
    await rating.save()
    await recomputeVendorAggregate(rating.vendorId, trx)
  })
  return rating
}

/** The customer's own rating of an order they placed, or a 404. */
export async function findOrderForCustomer(orderUuid: string, user: User): Promise<Order> {
  const customer = await activeCustomerOf(user.id)
  const order = customer
    ? await Order.query().where('uuid', orderUuid).where('customerId', customer.id).first()
    : null
  if (!order) throw new RatingError('Order not found', 404)
  return order
}

/* ------------------------------------------------------------------------ */
/* The vendor's side                                                          */
/* ------------------------------------------------------------------------ */

async function vendorRating(vendor: Vendor, ratingUuid: string): Promise<VendorRating> {
  const rating = await VendorRating.query()
    .where('uuid', ratingUuid)
    .where('vendorId', vendor.id)
    .first()
  if (!rating) throw new RatingError('Rating not found', 404)
  return rating
}

/** The vendor's one public reply to a rating, moderated before it's shown. */
export async function replyToRating(vendor: Vendor, ratingUuid: string, reply: string) {
  const rating = await vendorRating(vendor, ratingUuid)
  if (rating.vendorReply) throw new RatingError("You've already replied to this rating.")
  if (rating.status === 'hidden') throw new RatingError('This rating is hidden.')
  const result = await moderateContent(
    { type: 'vendor_rating', id: rating.id, vendorId: vendor.id },
    reply,
    { senderRole: 'vendor', supersede: false, caseDetails: { part: 'reply' } }
  )
  if (result.status === 'blocked') throw new RatingBlockedError(result.reason!)
  rating.merge({
    vendorReply: reply.trim(),
    vendorReplyStatus: result.status,
    vendorRepliedAt: DateTime.now(),
  })
  await rating.save()
  return rating
}

/** The vendor reports a rating; a moderator decides whether to hide it. One open report per rating. */
export async function reportRating(vendor: Vendor, ratingUuid: string, reason: string) {
  const rating = await vendorRating(vendor, ratingUuid)
  const dedupKey = `rating-report:${rating.uuid}`
  const open = await ModerationCase.query()
    .where('dedupKey', dedupKey)
    .whereNot('status', 'resolved')
    .first()
  if (open) return rating
  await ModerationCase.create({
    uuid: string.uuid(),
    messageId: null,
    subjectType: 'vendor_rating',
    subjectId: rating.id,
    vendorId: vendor.id,
    customerId: rating.customerId,
    source: 'report',
    priority: 60,
    status: 'open',
    missedByAutomation: false,
    dedupKey,
    details: { subject: 'vendor_rating', part: 'report', reason },
  })
  return rating
}

/**
 * A moderator's decision on a vendor_rating case, by which part it's about:
 * the body or the reply (approve shows it, block rejects it), or a report
 * (block hides the whole rating and recomputes the aggregate).
 */
export async function decideRatingCase(
  rating: VendorRating,
  part: RatingPart,
  decision: 'approve' | 'block'
) {
  if (part === 'body') {
    rating.bodyStatus = decision === 'approve' ? 'approved' : 'rejected'
    await rating.save()
  } else if (part === 'reply') {
    rating.vendorReplyStatus = decision === 'approve' ? 'approved' : 'rejected'
    await rating.save()
  } else if (decision === 'block') {
    await db.transaction(async (trx) => {
      rating.useTransaction(trx)
      rating.status = 'hidden'
      await rating.save()
      await recomputeVendorAggregate(rating.vendorId, trx)
    })
  }
}

/** A listed vendor's visible ratings, newest first. */
export async function listPublicRatings(vendor: Vendor): Promise<VendorRating[]> {
  return VendorRating.query()
    .where('vendorId', vendor.id)
    .where('status', 'visible')
    .preload('customer')
    .orderBy('ratedAt', 'desc')
    .orderBy('id', 'desc')
    .limit(config.publicListLimit)
}

/* ------------------------------------------------------------------------ */
/* The vendor rates the customer                                              */
/* ------------------------------------------------------------------------ */

/** After delivery, once per order: private stars and a note for staff and this vendor. */
export async function rateCustomer(
  order: Order,
  vendor: Vendor,
  input: { stars: number; note?: string | null }
): Promise<CustomerRating> {
  if (order.vendorId !== vendor.id) throw new RatingError('Order not found', 404)
  if (order.status !== 'delivered') {
    throw new RatingError('You can rate the customer once the order is delivered.', 422)
  }
  if (!order.customerId) throw new RatingError('This order has no customer.', 422)
  // Never a rating of your own customer account (identity_service.ts#isSameParty).
  if (await isSameParty({ customerId: order.customerId, vendor })) {
    throw new RatingError("You can't rate your own customer account.", 422)
  }
  if (await CustomerRating.findBy('orderId', order.id)) {
    throw new RatingError("You've already rated this customer for this order.")
  }
  const rating = await CustomerRating.create({
    orderId: order.id,
    vendorId: vendor.id,
    customerId: order.customerId,
    stars: input.stars,
    note: input.note?.trim() || null,
  })
  await flagLowCustomerRatings(order.customerId)
  return rating
}

async function openBehavioralCase(
  dedupKey: string,
  subject: { vendorId?: number | null; customerId?: number | null },
  details: Record<string, unknown>
) {
  const open = await ModerationCase.query()
    .where('dedupKey', dedupKey)
    .whereNot('status', 'resolved')
    .first()
  if (open) return
  await ModerationCase.create({
    uuid: string.uuid(),
    messageId: null,
    vendorId: subject.vendorId ?? null,
    customerId: subject.customerId ?? null,
    source: 'behavioral',
    priority: 60,
    status: 'open',
    missedByAutomation: false,
    dedupKey,
    details,
  })
}

/** Low ratings of one customer from several vendors open a behavioral case. */
async function flagLowCustomerRatings(customerId: number) {
  const since = DateTime.now().minus({ days: config.customerWindowDays }).toSQL()!
  const low = await CustomerRating.query()
    .where('customerId', customerId)
    .where('stars', '<=', config.lowCustomerStars)
    .where('createdAt', '>=', since)
  const vendors = new Set(low.map((rating) => rating.vendorId))
  if (vendors.size < config.lowCustomerVendors) return
  const customer = await Customer.find(customerId)
  await openBehavioralCase(
    `low-customer-ratings:${customer?.uuid ?? customerId}`,
    { customerId },
    {
      pattern: 'low_ratings_from_vendors',
      vendors: vendors.size,
      windowDays: config.customerWindowDays,
    }
  )
}

/** A burst of 5-star ratings on one vendor from brand-new accounts opens a case. */
async function flagRatingBurst(vendorId: number) {
  const since = DateTime.now().minus({ days: config.burstWindowDays })
  const recent = await VendorRating.query()
    .where('vendorId', vendorId)
    .where('stars', 5)
    .where('source', 'order')
    .where('ratedAt', '>=', since.toSQL()!)
    .preload('customer')
  let fromNewAccounts = 0
  for (const rating of recent) {
    const userId = rating.customer?.userId
    const user = userId ? await User.find(userId) : null
    // A guest (no account) counts as new.
    const ageDays = user?.createdAt ? rating.ratedAt.diff(user.createdAt, 'days').days : 0
    if (ageDays < config.burstNewAccountDays) fromNewAccounts++
  }
  if (fromNewAccounts < config.burstFiveStarCount) return
  const vendor = await Vendor.find(vendorId)
  await openBehavioralCase(
    `rating-burst:${vendor?.uuid ?? vendorId}`,
    { vendorId },
    {
      pattern: 'five_star_burst_from_new_accounts',
      count: fromNewAccounts,
      windowDays: config.burstWindowDays,
    }
  )
}

/* ------------------------------------------------------------------------ */
/* Rating requests                                                            */
/* ------------------------------------------------------------------------ */

/** The signed API path a guest's rating link POSTs to (stars only). */
export function signedGuestRatingPath(order: Order): string {
  return signedUrlFor(
    'ratings.guest',
    { uuid: order.uuid },
    { expiresIn: GUEST_RATING_LINK_TTL, purpose: GUEST_RATING_SIGNATURE_PURPOSE }
  )
}

function ratingUrlFor(order: Order, customer: Customer): string {
  const page = env.get('RATINGS_URL')
  if (customer.userId) {
    return page ? `${page}?order=${order.uuid}` : `/v1/orders/${order.uuid}/rating`
  }
  const path = signedGuestRatingPath(order)
  return page ? `${page}?link=${encodeURIComponent(path)}` : path
}

/**
 * Daily: emails customers whose delivered order is due a rating request -
 * the first 3 days after delivery, reminders at 7 and 14 - until they rate,
 * the window closes, or the order is refunded/cancelled (no longer
 * `delivered`). Counted only when the mail went out, so a failure retries
 * the next day.
 */
export async function sendRatingRequests(now = DateTime.now()): Promise<number> {
  const days = config.requestDays
  const orders = await Order.query()
    .where('status', 'delivered')
    .whereNotNull('deliveredAt')
    .where('deliveredAt', '>=', now.minus({ days: config.windowDays }).toSQL()!)
    .where('ratingRequestCount', '<', days.length)
    .whereNotExists((query) =>
      query.from('vendor_ratings').whereRaw('vendor_ratings.order_id = orders.id')
    )
  let sent = 0
  for (const order of orders) {
    const dueAfterDays = days[order.ratingRequestCount]
    if (now.diff(order.deliveredAt!, 'days').days < dueAfterDays) continue
    const customer = order.customerId ? await Customer.find(order.customerId) : null
    if (!customer) continue
    const user = customer.userId ? await User.find(customer.userId) : null
    const email = user?.email ?? customer.email
    if (!email) continue
    try {
      await mail.send(
        new RatingRequestNotification(
          email,
          order.orderNumber,
          ratingUrlFor(order, customer),
          order.ratingRequestCount > 0
        )
      )
    } catch (error) {
      logger.error(
        { orderUuid: order.uuid, error: String(error) },
        'Failed to send a rating request'
      )
      continue
    }
    order.merge({
      ratingRequestCount: order.ratingRequestCount + 1,
      ratingLastRequestedAt: now,
    })
    await order.save()
    sent++
  }
  return sent
}

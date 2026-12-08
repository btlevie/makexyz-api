/**
 * One-off imports from the legacy MakeXYZ app (docs/plans/manual_quotes.md,
 * Step 9), from JSON export files - no legacy database credentials live in
 * this app. Both imports are idempotent: run them again and nothing is
 * duplicated.
 *
 * Ratings (`node ace legacy:import-vendor-ratings ratings.json`) - export
 * the legacy `xyz.models.Rating` rows where `completed` and `approved` are
 * both true (`sender` is the maker being rated), as an array of:
 *
 *   { "legacyId": 123,                       // the legacy rating id
 *     "makerEmail": "shop@example.com",      // the rated maker's login email
 *     "stars": 5,
 *     "body": "Great prints" | null,
 *     "vendorReply": "Thanks!" | null,
 *     "vendorRepliedAt": "2024-05-02T10:00:00Z" | null,
 *     "createdAt": "2024-05-01T09:00:00Z",   // when it was given
 *     "reviewerName": "Sam C." | null,
 *     "customerRef": "456" | null,           // legacy customer, kept as a reference
 *     "orderRef": "789" | null }             // legacy order, kept as a reference
 *
 * A maker is matched to a vendor by their account email (case-insensitive);
 * unmatched makers are reported and skipped. Text and replies go through
 * the moderation pipeline; anything it doesn't simply allow is imported
 * hidden (rejected), without opening a case. Imported ratings count in the
 * vendor's aggregate and show publicly like a manual order's.
 *
 * City pages (`node ace legacy:import-service-locations cities.json`) - the
 * legacy `ServiceLocation` rows as names, slugs and postal codes only:
 *
 *   { "slug": "Austin-TX", "city": "Austin", "state": "TX", "country": "US",
 *     "postalCodes": ["78701", "78702"] }
 *
 * A ZIP-suffixed legacy slug (`Tacoma-WA-98465`) isn't a page of its own:
 * its ZIP becomes a postal code of the city's page. Pages are created
 * non-indexable and without a Google place ID - a vendor geocoded in the same
 * city, or the scoring job, takes it from there.
 */
import string from '@adonisjs/core/helpers/string'
import { DateTime } from 'luxon'
import ServiceLocation from '#models/service_location'
import ServiceLocationPostalCode from '#models/service_location_postal_code'
import Vendor from '#models/vendor'
import VendorRating from '#models/vendor_rating'
import { moderateMessage } from '#services/moderation/pipeline'
import {
  addPostalCode,
  CityPageExistsError,
  createCityPage,
  findByCity,
} from '#services/service_location_service'
import { recomputeVendorAggregate } from '#services/vendor_rating_service'

export interface LegacyRatingRow {
  legacyId: number | string
  makerEmail: string
  stars: number
  body?: string | null
  vendorReply?: string | null
  vendorRepliedAt?: string | null
  createdAt: string
  reviewerName?: string | null
  customerRef?: string | number | null
  orderRef?: string | number | null
}

export interface RatingImportSummary {
  imported: number
  alreadyImported: number
  invalid: { legacyId: unknown; reason: string }[]
  unmatchedMakers: string[]
  hiddenText: number
  vendorsUpdated: number
}

/** Allowed outright by moderation -> shown; anything else -> imported hidden. */
async function moderatedStatus(text: string, role: 'customer' | 'vendor') {
  const outcome = await moderateMessage({
    text,
    senderRole: role,
    channel: 'web',
    conversation: { kind: 'profile', isFirstMessage: false, orderStatus: null },
  })
  return outcome.decision === 'allow' ? ('approved' as const) : ('rejected' as const)
}

function validRow(row: LegacyRatingRow): string | null {
  if (row.legacyId === undefined || row.legacyId === null || row.legacyId === '') {
    return 'missing legacyId'
  }
  if (!row.makerEmail || typeof row.makerEmail !== 'string') return 'missing makerEmail'
  if (!Number.isInteger(row.stars) || row.stars < 1 || row.stars > 5) return 'stars must be 1-5'
  if (!row.createdAt || !DateTime.fromISO(row.createdAt).isValid) return 'invalid createdAt'
  return null
}

export async function importLegacyRatings(
  rows: LegacyRatingRow[],
  options: { dryRun?: boolean } = {}
): Promise<RatingImportSummary> {
  const summary: RatingImportSummary = {
    imported: 0,
    alreadyImported: 0,
    invalid: [],
    unmatchedMakers: [],
    hiddenText: 0,
    vendorsUpdated: 0,
  }
  const vendorByEmail = new Map<string, Vendor | null>()
  const touchedVendors = new Set<number>()
  const unmatched = new Set<string>()

  for (const row of rows) {
    const problem = validRow(row)
    if (problem) {
      summary.invalid.push({ legacyId: row.legacyId, reason: problem })
      continue
    }
    const legacyReference = `rating:${row.legacyId}`
    if (await VendorRating.findBy('legacyReference', legacyReference)) {
      summary.alreadyImported++
      continue
    }

    const email = row.makerEmail.trim().toLowerCase()
    if (!vendorByEmail.has(email)) {
      const vendor = await Vendor.query()
        .whereHas('user', (user) => user.whereRaw('lower(email) = ?', [email]))
        .first()
      vendorByEmail.set(email, vendor)
    }
    const vendor = vendorByEmail.get(email)
    if (!vendor) {
      unmatched.add(email)
      continue
    }

    const body = row.body?.trim() || null
    const reply = row.vendorReply?.trim() || null
    const bodyStatus = body ? await moderatedStatus(body, 'customer') : null
    const replyStatus = reply ? await moderatedStatus(reply, 'vendor') : null
    if (bodyStatus === 'rejected' || replyStatus === 'rejected') summary.hiddenText++

    if (!options.dryRun) {
      await VendorRating.create({
        uuid: string.uuid(),
        vendorId: vendor.id,
        orderId: null,
        customerId: null,
        stars: row.stars,
        body,
        bodyVisibility: 'public',
        bodyStatus,
        status: 'visible',
        vendorReply: reply,
        vendorReplyStatus: replyStatus,
        vendorRepliedAt:
          reply && row.vendorRepliedAt ? DateTime.fromISO(row.vendorRepliedAt) : null,
        source: 'legacy',
        legacyReference,
        reviewerName: row.reviewerName?.trim().slice(0, 120) || null,
        legacyDetails: {
          customerRef:
            row.customerRef === undefined || row.customerRef === null
              ? null
              : String(row.customerRef),
          orderRef:
            row.orderRef === undefined || row.orderRef === null ? null : String(row.orderRef),
        },
        ratedAt: DateTime.fromISO(row.createdAt),
      })
    }
    summary.imported++
    touchedVendors.add(vendor.id)
  }

  if (!options.dryRun) {
    for (const vendorId of touchedVendors) {
      await recomputeVendorAggregate(vendorId)
    }
  }
  summary.vendorsUpdated = touchedVendors.size
  summary.unmatchedMakers = [...unmatched]
  return summary
}

export interface LegacyLocationRow {
  slug: string
  city: string
  state?: string | null
  country: string
  postalCodes?: string[]
}

export interface LocationImportSummary {
  created: number
  existing: number
  postalCodesAdded: number
  invalid: { slug: unknown; reason: string }[]
}

/** `Tacoma-WA-98465` -> { slug: 'tacoma-wa', zip: '98465' }. */
export function foldLegacySlug(slug: string): { slug: string; zip: string | null } {
  const lower = slug.trim().toLowerCase()
  const match = lower.match(/^(.*)-(\d{5})(?:-\d{4})?$/)
  return match ? { slug: match[1], zip: match[2] } : { slug: lower, zip: null }
}

export async function importLegacyServiceLocations(
  rows: LegacyLocationRow[],
  options: { dryRun?: boolean } = {}
): Promise<LocationImportSummary> {
  const summary: LocationImportSummary = {
    created: 0,
    existing: 0,
    postalCodesAdded: 0,
    invalid: [],
  }

  for (const row of rows) {
    if (!row.slug || !row.city || !row.country || row.country.trim().length !== 2) {
      summary.invalid.push({ slug: row.slug, reason: 'needs slug, city and a 2-letter country' })
      continue
    }
    const { slug, zip } = foldLegacySlug(row.slug)
    const country = row.country.trim().toUpperCase()
    const state = row.state?.trim() || null
    const postalCodes = [...new Set([...(row.postalCodes ?? []), ...(zip ? [zip] : [])])]

    let page =
      (await ServiceLocation.findBy('slug', slug)) ?? (await findByCity(row.city, state, country))
    if (page) {
      summary.existing++
    } else if (!options.dryRun) {
      try {
        page = await createCityPage({ city: row.city.trim(), state, country, placeId: null, slug })
      } catch (error) {
        if (!(error instanceof CityPageExistsError)) throw error
        page = error.location
      }
      summary.created++
    } else {
      summary.created++
    }

    if (options.dryRun || !page) {
      summary.postalCodesAdded += postalCodes.length
      continue
    }
    for (const postalCode of postalCodes) {
      const normalized = postalCode.trim().toUpperCase()
      const known = await ServiceLocationPostalCode.query()
        .where('country', country)
        .where('postalCode', normalized)
        .first()
      if (known) continue
      await addPostalCode(page, country, normalized)
      summary.postalCodesAdded++
    }
  }
  return summary
}

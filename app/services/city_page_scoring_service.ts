/**
 * Which city pages are indexable (docs/plans/manual_quotes.md, 2g) - a port
 * of the legacy score_city_pages. A page is indexable when it passes any one
 * of:
 *
 * - supply: at least 3 active vendors within 25 miles;
 * - demand: Search Console shows at least 1 click or 50 impressions in the
 *   trailing window, or at least 3 distinct first-party sessions in 90 days
 *   (searches that resolved to the page, plus visitors arriving on it from
 *   outside the site) - the two sources are additive;
 * - revenue: a paid order shipped to the city in the last 730 days.
 *
 * Everything else is served noindex and left out of GET /v1/locations. Each
 * indexable page also lists up to 15 non-indexable towns within 50 miles as
 * served areas ("Serving: ..."). Distances use place_coordinates for both
 * the page and the vendors.
 *
 * When Search Console isn't configured or the call fails, each page keeps
 * its previous Search Console numbers - an outage never reads as "no
 * demand". A Search Console "Pages" CSV can stand in for the API
 * (node ace seo:score-city-pages --gsc pages.csv), and --dry-run reports
 * without saving.
 */
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import vendorSearchConfig from '#config/vendor_search'
import LandingPageVisit from '#models/landing_page_visit'
import SearchEvent from '#models/search_event'
import ServiceLocation from '#models/service_location'
import ServiceLocationPostalCode from '#models/service_location_postal_code'
import Vendor from '#models/vendor'
import { coordinatesFor, ensureCoordinates } from '#services/place_cache_service'
import {
  getSearchConsoleClient,
  pageMetricsBySlug,
  slugFromPath,
  type PageMetricsRow,
} from '#services/search_console_service'
import { haversineKm, KM_PER_MILE, type LatLng } from '#services/vendor_ranking'

const rules = vendorSearchConfig.cityPages.scoring

/** Order statuses that mean the order was paid for (captured) and is going, or went, to its address. */
const PAID_ORDER_STATUSES = ['accepted', 'in_progress', 'ready_to_ship', 'shipped', 'delivered']

export interface PageScore {
  slug: string
  isIndexable: boolean
  wasIndexable: boolean
  nearbyVendorCount: number
  gscClicks: number | null
  gscImpressions: number | null
  firstPartySessions: number
  recentOrders: number
  demand: boolean
  servedAreaNames: string[]
}

export interface ScoringSummary {
  /** Where the Search Console numbers came from. */
  gsc: 'api' | 'csv' | 'unconfigured' | 'failed'
  scored: number
  indexable: number
  newlyIndexable: string[]
  noLongerIndexable: string[]
  pages: PageScore[]
}

function miles(a: LatLng, b: LatLng): number {
  return haversineKm(a, b) / KM_PER_MILE
}

/** Distinct first-party sessions per page slug: resolved searches plus outside arrivals. */
async function firstPartySessions(
  pages: ServiceLocation[],
  since: DateTime
): Promise<Map<number, number>> {
  const sessions = new Map<number, Set<string>>()
  const add = (pageId: number, key: string) => {
    const set = sessions.get(pageId) ?? new Set<string>()
    set.add(key)
    sessions.set(pageId, set)
  }

  const searches = await SearchEvent.query()
    .whereNotNull('matchedLocationId')
    .where('createdAt', '>=', since.toSQL()!)
    .select('id', 'matched_location_id', 'session_key')
  for (const search of searches) {
    add(search.matchedLocationId!, search.sessionKey ?? `search-${search.id}`)
  }

  const bySlug = new Map(pages.map((page) => [page.slug, page.id]))
  const visits = await LandingPageVisit.query()
    .where('isInternalReferrer', false)
    .where('createdAt', '>=', since.toSQL()!)
    .whereRaw('lower(path) like ?', [`${vendorSearchConfig.cityPages.pathPrefix.toLowerCase()}%`])
    .select('id', 'path', 'session_key')
  for (const visit of visits) {
    const slug = slugFromPath(visit.path)
    const pageId = slug ? bySlug.get(slug) : undefined
    if (pageId) add(pageId, visit.sessionKey ?? `visit-${visit.id}`)
  }

  return new Map([...sessions].map(([pageId, set]) => [pageId, set.size]))
}

/** Paid orders shipped to the page's city (by its postal codes, or its city name) since `since`. */
async function recentOrders(page: ServiceLocation, since: DateTime): Promise<number> {
  const mapped = await ServiceLocationPostalCode.query()
    .where('serviceLocationId', page.id)
    .select('postal_code')
  const postalCodes = mapped.map((row) => row.postalCode.toUpperCase())
  const result = await db
    .from('orders')
    .join('addresses', 'addresses.id', 'orders.address_id')
    .whereIn('orders.status', PAID_ORDER_STATUSES)
    .where('orders.created_at', '>=', since.toSQL()!)
    .whereRaw('upper(addresses.country) = ?', [page.country.toUpperCase()])
    .where((query) => {
      query.where((byCity) =>
        byCity
          .whereRaw('lower(addresses.city) = ?', [page.city.toLowerCase()])
          .whereRaw("lower(coalesce(addresses.state, '')) = ?", [(page.state ?? '').toLowerCase()])
      )
      if (postalCodes.length > 0) {
        query.orWhereRaw(
          `upper(addresses.postal_code) in (${postalCodes.map(() => '?').join(', ')})`,
          postalCodes
        )
      }
    })
    .count('* as total')
    .first()
  return Number(result?.total ?? 0)
}

/**
 * Scores every city page and (unless dryRun) saves the result. `gscRows`
 * replaces the Search Console API with rows from a CSV export.
 */
export async function scoreCityPages(
  options: { now?: DateTime; gscRows?: PageMetricsRow[]; dryRun?: boolean } = {}
): Promise<ScoringSummary> {
  const now = options.now ?? DateTime.now()
  const pages = await ServiceLocation.query().orderBy('id', 'asc')

  // Search Console: the API, a CSV, or nothing (previous numbers stand).
  let gsc: ScoringSummary['gsc']
  let gscBySlug: Map<string, { clicks: number; impressions: number }> | null = null
  if (options.gscRows) {
    gsc = 'csv'
    gscBySlug = pageMetricsBySlug(options.gscRows)
  } else {
    const end = now.minus({ days: rules.gscLagDays }).startOf('day')
    const result = await getSearchConsoleClient().pageMetrics(
      end.minus({ days: rules.gscWindowDays }),
      end
    )
    gsc = result.status === 'ok' ? 'api' : result.status
    if (result.status === 'ok') gscBySlug = pageMetricsBySlug(result.rows)
  }

  // Coordinates: every page and every active vendor, from the shared cache.
  const points = new Map<number, LatLng>()
  const cached = await coordinatesFor(pages.map((page) => page.placeId))
  for (const page of pages) {
    const point =
      (page.placeId ? cached.get(page.placeId) : undefined) ??
      (await ensureCoordinates(page.placeId))
    if (point) points.set(page.id, point)
  }
  const vendors = await Vendor.query().where('status', 'active').whereNotNull('placeId')
  const vendorCoordinates = await coordinatesFor(vendors.map((vendor) => vendor.placeId))
  const vendorPoints = vendors
    .map((vendor) => (vendor.placeId ? vendorCoordinates.get(vendor.placeId) : undefined))
    .filter((point): point is LatLng => !!point)

  const sessions = await firstPartySessions(pages, now.minus({ days: rules.firstPartyWindowDays }))
  const revenueSince = now.minus({ days: rules.revenueWindowDays })

  const scores = new Map<number, PageScore>()
  for (const page of pages) {
    const point = points.get(page.id)
    const nearbyVendorCount = point
      ? vendorPoints.filter((vendor) => miles(point, vendor) <= rules.supplyRadiusMiles).length
      : 0
    const metrics = gscBySlug ? (gscBySlug.get(page.slug) ?? { clicks: 0, impressions: 0 }) : null
    const gscClicks = metrics ? metrics.clicks : page.gscClicks
    const gscImpressions = metrics ? metrics.impressions : page.gscImpressions
    const firstParty = sessions.get(page.id) ?? 0
    const orders = await recentOrders(page, revenueSince)

    const demand =
      (gscClicks ?? 0) >= rules.gscMinClicks ||
      (gscImpressions ?? 0) >= rules.gscMinImpressions ||
      firstParty >= rules.firstPartyMinSessions
    const isIndexable = nearbyVendorCount >= rules.supplyMinVendors || demand || orders > 0

    scores.set(page.id, {
      slug: page.slug,
      isIndexable,
      wasIndexable: page.isIndexable,
      nearbyVendorCount,
      gscClicks,
      gscImpressions,
      firstPartySessions: firstParty,
      recentOrders: orders,
      demand,
      servedAreaNames: [],
    })
  }

  // Served areas: the nearest non-indexable towns around each indexable page.
  for (const page of pages) {
    const score = scores.get(page.id)!
    const point = points.get(page.id)
    if (!score.isIndexable || !point) continue
    score.servedAreaNames = pages
      .filter((other) => other.id !== page.id && !scores.get(other.id)!.isIndexable)
      .flatMap((other) => {
        const otherPoint = points.get(other.id)
        if (!otherPoint) return []
        const distance = miles(point, otherPoint)
        return distance <= rules.servedAreaRadiusMiles ? [{ other, distance }] : []
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, rules.servedAreaMax)
      .map(({ other }) => (other.state ? `${other.city}, ${other.state}` : other.city))
  }

  if (!options.dryRun) {
    for (const page of pages) {
      const score = scores.get(page.id)!
      page.merge({
        isIndexable: score.isIndexable,
        nearbyVendorCount: score.nearbyVendorCount,
        searchDemand: score.demand ? 1 : 0,
        firstPartySessions: score.firstPartySessions,
        recentOrders: score.recentOrders,
        servedAreaNames: score.servedAreaNames,
        scoredAt: now,
        ...(gscBySlug
          ? { gscClicks: score.gscClicks, gscImpressions: score.gscImpressions, gscCheckedAt: now }
          : {}),
      })
      await page.save()
    }
  }

  const all = [...scores.values()]
  return {
    gsc,
    scored: all.length,
    indexable: all.filter((score) => score.isIndexable).length,
    newlyIndexable: all.filter((s) => s.isIndexable && !s.wasIndexable).map((s) => s.slug),
    noLongerIndexable: all.filter((s) => !s.isIndexable && s.wasIndexable).map((s) => s.slug),
    pages: all,
  }
}

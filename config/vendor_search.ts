/**
 * Vendor directory constants - ranking, the newcomer boost, the price
 * indicator, response-time groups and Google caching limits. The values are
 * the legacy app's (makexyz/elastic/search_query.py, xyz/search/services.py,
 * xyz/search/mysql_backend.py); see docs/plans/manual_quotes.md, section 2.
 */
const vendorSearchConfig = {
  ranking: {
    /** ratingTier by rounded average rating; `unrated` when there are no ratings. */
    ratingTiers: { five: 1.2, four: 1.13, threeOrLess: 0.9, unrated: 1.05 },
    /** volume = min(volumeCap, 1 + ratingCount / volumeDivisor). */
    volumeDivisor: 100,
    volumeCap: 1.5,
    /** proximity = exp(ln(0.5) * max(0, km - proximityOffsetKm) / proximityScaleKm). */
    proximityOffsetKm: 10,
    proximityScaleKm: 1000,
    scoreMultiplier: 10,
    /** Results scoring below this are dropped. */
    minimumScore: 1,
  },
  newcomer: {
    /** Inserted at this 1-based position on the first page. */
    position: 5,
    maxDistanceMiles: 25,
  },
  pagination: { defaultPerPage: 20, maxPerPage: 50 },
  /** priceTier from the vendor's cheapest indicative price per cm3: below each bound -> that tier, else 4. */
  priceTierBounds: [0.49, 1.49, 3.24],
  /** Response time groups, by median hours: within a few hours / within a day / a few days. */
  responseTimeHours: { withinHours: 6, withinDay: 24 },
  response: {
    windowDays: 90,
    /** A reply (or decline) within this many days counts as a response. */
    responseDays: 7,
    /** The median is over this many most recent responded inquiries. */
    timeSampleSize: 6,
  },
  google: {
    /** Google allows coordinates to be cached for at most 30 days. */
    coordinateCacheDays: 30,
    /** RefreshPlaceCoordinates re-fetches entries expiring within this many days. */
    coordinateRefreshAheadDays: 5,
    /** Google recommends refreshing stored place IDs older than this. */
    placeIdRefreshMonths: 12,
  },
  search: {
    /** Searcher coordinates are rounded to this many decimals (about 100 m) before use. */
    coordinateDecimals: 3,
    /** search_events keep coordinates at this precision (about 1 km), and only for searchEventCoordinateDays. */
    loggedCoordinateDecimals: 2,
    searchEventCoordinateDays: 30,
    /** A search's canonical city page is the nearest indexable one within this distance. */
    canonicalMaxMiles: 50,
  },
  /**
   * The city-page SEO loop (docs/plans/manual_quotes.md, 2g) - the legacy
   * score_city_pages / location_candidates_digest values.
   */
  cityPages: {
    /** City page URLs on the frontend: `${pathPrefix}${slug}` (legacy: /3dprinters/). */
    pathPrefix: '/3dprinters/',
    candidates: {
      windowDays: 90,
      /** Distinct sessions searching a place before it's a candidate. */
      minSessions: 5,
      /** A candidate admins were told about is mentioned again after this long. */
      remindAfterDays: 30,
      sampleQueries: 5,
      postalCodes: 20,
    },
    scoring: {
      supplyMinVendors: 3,
      supplyRadiusMiles: 25,
      gscMinClicks: 1,
      gscMinImpressions: 50,
      gscWindowDays: 90,
      /** Search Console data lags; the window ends this many days back. */
      gscLagDays: 2,
      firstPartyMinSessions: 3,
      firstPartyWindowDays: 90,
      revenueWindowDays: 730,
      servedAreaRadiusMiles: 50,
      servedAreaMax: 15,
    },
  },
  /** Vendor ratings (docs/plans/manual_quotes.md, 2b). */
  ratings: {
    /** A delivered order can be rated for this long after delivery ... */
    windowDays: 60,
    /** ... and a rating edited for this long after it was given. */
    editDays: 14,
    maxBodyLength: 1000,
    /** Rating-request emails, in days after delivery (the first and two reminders). */
    requestDays: [3, 7, 14],
    publicListLimit: 50,
    /** This many 5-star ratings on one vendor ... */
    burstFiveStarCount: 3,
    /** ... within this many days ... */
    burstWindowDays: 7,
    /** ... from accounts younger than this opens a case. */
    burstNewAccountDays: 14,
    /** A vendor's customer rating at or below this is "low" ... */
    lowCustomerStars: 2,
    /** ... and this many vendors giving one within customerWindowDays opens a case. */
    lowCustomerVendors: 2,
    customerWindowDays: 180,
  },
}

export default vendorSearchConfig

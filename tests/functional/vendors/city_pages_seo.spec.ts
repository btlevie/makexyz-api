import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import LocationCandidatesDigestNotification from '#mails/location_candidates_digest_notification'
import Address from '#models/address'
import Customer from '#models/customer'
import LandingPageVisit from '#models/landing_page_visit'
import LocationCandidate from '#models/location_candidate'
import Order from '#models/order'
import SearchEvent from '#models/search_event'
import ServiceLocation from '#models/service_location'
import ServiceLocationPostalCode from '#models/service_location_postal_code'
import { detectCandidates, sendCandidatesDigest } from '#services/city_page_candidate_service'
import { scoreCityPages } from '#services/city_page_scoring_service'
import { fakeGeoClient } from '#services/google_geo_client'
import { cacheCoordinates } from '#services/place_cache_service'
import { fakeSearchConsoleClient } from '#services/search_console_service'
import { dataOf, listedVendor } from '#tests/helpers/directory'
import { expectStatus, signupAs } from '#tests/helpers/vendors'

/** A city page with cached coordinates (no vendor needed). */
async function cityPage(slug: string, city: string, state: string, lat: number, lng: number) {
  const placeId = `place-${slug}`
  await cacheCoordinates({ placeId, lat, lng })
  return ServiceLocation.create({
    slug,
    city,
    state,
    country: 'US',
    placeId,
    isIndexable: false,
    nearbyVendorCount: 0,
    searchDemand: 0,
    recentOrders: 0,
    firstPartySessions: 0,
  })
}

/** `sessions` distinct visitors searching an unpaged place. */
async function searches(
  sessions: number,
  place: { city: string; state: string; postalCode?: string; canonicalLocationId?: number | null }
) {
  for (let i = 0; i < sessions; i++) {
    await SearchEvent.create({
      rawQuery: `${place.city}, ${place.state}`,
      localityPlaceId: `place-${place.city.toLowerCase().replace(/\s+/g, '-')}`,
      city: place.city,
      state: place.state,
      country: 'US',
      postalCode: place.postalCode ?? null,
      matchedLocationId: null,
      canonicalLocationId: place.canonicalLocationId ?? null,
      resultCount: 3,
      sessionKey: `session-${place.city}-${i}`,
    })
  }
}

test.group('City pages | candidates from search demand', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    fakeGeoClient.reset()
    return async () => {
      fakeGeoClient.reset()
      mail.restore()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('a place searched by 5 distinct sessions becomes a candidate', async ({ assert }) => {
    const austin = await cityPage('austin-tx', 'Austin', 'TX', 30.2672, -97.7431)
    await searches(5, {
      city: 'Pflugerville',
      state: 'TX',
      postalCode: '78660',
      canonicalLocationId: austin.id,
    })
    await searches(4, { city: 'Manor', state: 'TX' })

    assert.equal(await detectCandidates(), 1)
    const [candidate] = await LocationCandidate.all()
    assert.equal(candidate.city, 'Pflugerville')
    assert.equal(candidate.placeKey, 'place:place-pflugerville')
    assert.equal(candidate.sessionCount, 5)
    assert.equal(candidate.canonicalLocationId, austin.id)
    assert.deepEqual(candidate.postalCodes, ['78660'])
    assert.deepEqual(candidate.sampleQueries, ['Pflugerville, TX'])
    assert.equal(candidate.status, 'new')

    // A place that has since got a page is no longer a candidate.
    await cityPage('manor-tx', 'Manor', 'TX', 30.3407, -97.5569)
    await searches(2, { city: 'Manor', state: 'TX' })
    assert.equal(await detectCandidates(), 1)
  })

  test('the weekly digest emails admins once, then reminds after 30 days', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    await signupAs(client, 'admin')
    const austin = await cityPage('austin-tx', 'Austin', 'TX', 30.2672, -97.7431)
    await searches(6, { city: 'Pflugerville', state: 'TX', canonicalLocationId: austin.id })

    assert.equal(await sendCandidatesDigest(), 1)
    mails.assertSentCount(LocationCandidatesDigestNotification, 1)
    const candidate = await LocationCandidate.firstOrFail()
    assert.equal(candidate.status, 'notified')

    assert.equal(await sendCandidatesDigest(), 0)
    mails.assertSentCount(LocationCandidatesDigestNotification, 1)

    assert.equal(await sendCandidatesDigest(DateTime.now().plus({ days: 31 })), 1)
    mails.assertSentCount(LocationCandidatesDigestNotification, 2)
  })

  test('an admin turns a candidate into a city page with its postal codes, or dismisses one', async ({
    client,
    assert,
  }) => {
    const { session: adminSession } = await signupAs(client, 'admin')
    const customer = await signupAs(client, 'customer')
    await searches(5, { city: 'Pflugerville', state: 'TX', postalCode: '78660' })
    await searches(5, { city: 'Hutto', state: 'TX' })
    await detectCandidates()

    const list = await client.get('/v1/admin/location-candidates').withSession(adminSession)
    list.assertStatus(200)
    assert.lengthOf(dataOf(list), 2)
    await expectStatus(
      client.get('/v1/admin/location-candidates').withSession(customer.session),
      403
    )

    const pflugerville = await LocationCandidate.findByOrFail('city', 'Pflugerville')
    const actioned = await client
      .post(`/v1/admin/location-candidates/${pflugerville.uuid}/action`)
      .withSession(adminSession)
      .json({})
    actioned.assertStatus(200)
    assert.equal(dataOf(actioned).location.slug, 'pflugerville-tx')
    assert.isFalse(dataOf(actioned).location.isIndexable)
    const page = await ServiceLocation.findByOrFail('slug', 'pflugerville-tx')
    assert.equal(page.placeId, 'place-pflugerville')
    assert.isNotNull(await ServiceLocationPostalCode.findBy('postalCode', '78660'))
    await pflugerville.refresh()
    assert.equal(pflugerville.status, 'actioned')

    const again = await client
      .post(`/v1/admin/location-candidates/${pflugerville.uuid}/action`)
      .withSession(adminSession)
      .json({})
    again.assertStatus(409)

    const hutto = await LocationCandidate.findByOrFail('city', 'Hutto')
    const dismissed = await client
      .post(`/v1/admin/location-candidates/${hutto.uuid}/dismiss`)
      .withSession(adminSession)
    dismissed.assertStatus(200)
    assert.equal(dataOf(dismissed).status, 'dismissed')

    // Dismissed candidates keep their status when demand continues.
    await searches(3, { city: 'Hutto', state: 'TX' })
    await detectCandidates()
    await hutto.refresh()
    assert.equal(hutto.status, 'dismissed')
  })
})

test.group('City pages | scoring', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    fakeGeoClient.reset()
    fakeSearchConsoleClient.reset()
    return async () => {
      fakeGeoClient.reset()
      fakeSearchConsoleClient.reset()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('supply: 3 vendors within 25 miles make a page indexable, with nearby towns as served areas', async ({
    client,
    assert,
  }) => {
    for (let i = 0; i < 3; i++) await listedVendor({ city: 'austin' })
    // ~28 miles from Austin: no supply of its own, but served by Austin.
    await cityPage('georgetown-tx', 'Georgetown', 'TX', 30.6327, -97.6779)
    // ~74 miles: too far to be a served area.
    await cityPage('san-antonio-tx', 'San Antonio', 'TX', 29.4241, -98.4936)

    const summary = await scoreCityPages()
    assert.equal(summary.gsc, 'unconfigured')
    const austin = await ServiceLocation.findByOrFail('slug', 'austin-tx')
    assert.isTrue(austin.isIndexable)
    assert.equal(austin.nearbyVendorCount, 3)
    assert.deepEqual(austin.servedAreaNames, ['Georgetown, TX'])
    assert.isNotNull(austin.scoredAt)
    const georgetown = await ServiceLocation.findByOrFail('slug', 'georgetown-tx')
    assert.isFalse(georgetown.isIndexable)
    assert.deepEqual(summary.newlyIndexable, ['austin-tx'])

    const locations = await client.get('/v1/locations')
    assert.deepEqual(
      dataOf(locations).map((page: any) => [page.slug, page.servedAreaNames]),
      [['austin-tx', ['Georgetown, TX']]]
    )
  })

  test('demand: Search Console clicks or impressions, and an outage keeps the last numbers', async ({
    assert,
  }) => {
    await cityPage('waco-tx', 'Waco', 'TX', 31.5493, -97.1467)
    await cityPage('temple-tx', 'Temple', 'TX', 31.0982, -97.3428)
    fakeSearchConsoleClient.rows = [
      { page: 'https://www.makexyz.com/3dprinters/waco-tx', clicks: 0, impressions: 60 },
      { page: 'https://www.makexyz.com/3dprinters/temple-tx/', clicks: 0, impressions: 10 },
    ]

    const first = await scoreCityPages()
    assert.equal(first.gsc, 'api')
    const waco = await ServiceLocation.findByOrFail('slug', 'waco-tx')
    assert.isTrue(waco.isIndexable)
    assert.equal(waco.gscImpressions, 60)
    assert.equal(waco.searchDemand, 1)
    const temple = await ServiceLocation.findByOrFail('slug', 'temple-tx')
    assert.isFalse(temple.isIndexable)
    // The window ends 2 days back (reporting lag) and spans 90 days.
    const [request] = fakeSearchConsoleClient.requests
    assert.equal(request.end, DateTime.now().minus({ days: 2 }).toISODate())

    // Search Console down: previous numbers stand, the page stays indexable.
    fakeSearchConsoleClient.failing = true
    const second = await scoreCityPages()
    assert.equal(second.gsc, 'failed')
    await waco.refresh()
    assert.isTrue(waco.isIndexable)
    assert.equal(waco.gscImpressions, 60)
  })

  test('demand: 3 first-party sessions from searches and outside arrivals', async ({ assert }) => {
    const waco = await cityPage('waco-tx', 'Waco', 'TX', 31.5493, -97.1467)
    await SearchEvent.create({ matchedLocationId: waco.id, resultCount: 1, sessionKey: 's1' })
    await SearchEvent.create({ matchedLocationId: waco.id, resultCount: 1, sessionKey: 's1' })
    await LandingPageVisit.create({
      path: '/3dprinters/waco-tx',
      referrer: 'https://www.google.com/',
      isInternalReferrer: false,
      sessionKey: 's2',
    })
    // An internal navigation doesn't count as demand.
    await LandingPageVisit.create({
      path: '/3dprinters/waco-tx',
      referrer: 'https://www.makexyz.com/',
      isInternalReferrer: true,
      sessionKey: 's9',
    })

    await scoreCityPages()
    await waco.refresh()
    assert.equal(waco.firstPartySessions, 2)
    assert.isFalse(waco.isIndexable)

    await LandingPageVisit.create({
      path: '/3dprinters/Waco-TX-76701',
      referrer: null,
      isInternalReferrer: false,
      sessionKey: 's3',
    })
    await scoreCityPages()
    await waco.refresh()
    assert.equal(waco.firstPartySessions, 3)
    assert.isTrue(waco.isIndexable)
  })

  test('revenue: a paid order shipped to the city in the last two years', async ({ assert }) => {
    const waco = await cityPage('waco-tx', 'Waco', 'TX', 31.5493, -97.1467)
    const customer = await Customer.create({ uuid: string.uuid() })
    const address = await Address.create({
      uuid: string.uuid(),
      ownerType: 'customer',
      customerId: customer.id,
      recipientName: 'Sam',
      line1: '1 Main St',
      city: 'Waco',
      state: 'TX',
      postalCode: '76701',
      country: 'US',
      isDefault: false,
    })
    const order = await Order.create({
      uuid: string.uuid(),
      customerId: customer.id,
      orderNumber: `ORD-${string.generateRandom(10).toUpperCase()}`,
      subtotal: '50.00',
      tax: '0.00',
      total: '50.00',
      status: 'cancelled',
      addressId: address.id,
    })

    await scoreCityPages()
    await waco.refresh()
    assert.isFalse(waco.isIndexable)

    order.status = 'delivered'
    await order.save()
    await scoreCityPages()
    await waco.refresh()
    assert.equal(waco.recentOrders, 1)
    assert.isTrue(waco.isIndexable)
  })

  test('a CSV export stands in for the API, and a dry run saves nothing', async ({ assert }) => {
    await cityPage('waco-tx', 'Waco', 'TX', 31.5493, -97.1467)
    const summary = await scoreCityPages({
      gscRows: [{ page: '/3dprinters/waco-tx', clicks: 3, impressions: 20 }],
      dryRun: true,
    })
    assert.equal(summary.gsc, 'csv')
    assert.deepEqual(summary.newlyIndexable, ['waco-tx'])
    assert.lengthOf(fakeSearchConsoleClient.requests, 0)

    const waco = await ServiceLocation.findByOrFail('slug', 'waco-tx')
    assert.isFalse(waco.isIndexable)
    assert.isNull(waco.scoredAt)
    assert.isNull(waco.gscClicks)
  })
})

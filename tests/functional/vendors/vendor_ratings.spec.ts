import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import RatingRequestNotification from '#mails/rating_request_notification'
import Customer from '#models/customer'
import CustomerRating from '#models/customer_rating'
import MessagingRiskProfile from '#models/messaging_risk_profile'
import ModerationCase from '#models/moderation_case'
import Order from '#models/order'
import ServiceLocation from '#models/service_location'
import ServiceLocationPostalCode from '#models/service_location_postal_code'
import User from '#models/user'
import Vendor from '#models/vendor'
import VendorRating from '#models/vendor_rating'
import { fakeGeoClient } from '#services/google_geo_client'
import {
  foldLegacySlug,
  importLegacyRatings,
  importLegacyServiceLocations,
} from '#services/legacy_import_service'
import { clearRuleConfigCache } from '#services/moderation/rule_registry'
import { fakePaymentGateway } from '#services/payment_gateway_service'
import { fakeTaxCalculator } from '#services/tax_calculator_service'
import { sendRatingRequests, signedGuestRatingPath } from '#services/vendor_rating_service'
import { listedVendor } from '#tests/helpers/directory'
import { dataOf, paidManualOrder } from '#tests/helpers/manual_quotes'
import {
  acceptedOrder,
  activeVendor,
  startInquiry,
  verifiedCustomer,
} from '#tests/helpers/messaging'
import { expectStatus, signupAs } from '#tests/helpers/vendors'

/** A paid manual order, marked delivered `daysAgo` days ago. */
async function deliveredManualOrder(client: any, daysAgo = 1) {
  const parties = await paidManualOrder(client)
  const order = await Order.findByOrFail('uuid', parties.orderUuid)
  order.merge({ status: 'delivered', deliveredAt: DateTime.now().minus({ days: daysAgo }) })
  await order.save()
  return { ...parties, order }
}

/** An instant-quote order between a customer and vendor, delivered `daysAgo` days ago. */
async function deliveredInstantOrder(customer: Customer, vendor: Vendor, daysAgo = 1) {
  const order = await acceptedOrder(customer, vendor, 'delivered')
  order.deliveredAt = DateTime.now().minus({ days: daysAgo })
  await order.save()
  return order
}

function rate(client: any, session: any, orderUuid: string, body: object) {
  return client.post(`/v1/orders/${orderUuid}/rating`).withSession(session).json(body)
}

test.group('Vendor ratings', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    clearRuleConfigCache()
    fakeGeoClient.reset()
    fakePaymentGateway.reset()
    fakeTaxCalculator.reset()
    return async () => {
      drive.restore('s3')
      clearRuleConfigCache()
      fakeGeoClient.reset()
      mail.restore()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test("the customer rates a delivered manual order; it's public and counts", async ({
    client,
    assert,
  }) => {
    const { customer, vendor, order } = await deliveredManualOrder(client)

    const response = await rate(client, customer.session, order.uuid, {
      stars: 5,
      body: 'Excellent brackets, shipped fast.',
    })
    response.assertStatus(201)
    assert.equal(dataOf(response).bodyStatus, 'approved')
    assert.equal(dataOf(response).bodyVisibility, 'public')

    await vendor.vendor.refresh()
    assert.equal(vendor.vendor.ratingCount, 1)
    assert.equal(Number(vendor.vendor.ratingAverage), 5)

    const list = await client.get(`/v1/vendors/${vendor.vendor.profileSlug}/ratings`)
    list.assertStatus(200)
    assert.deepEqual(dataOf(list).summary, { average: 5, count: 1 })
    const [shown] = dataOf(list).ratings
    assert.equal(shown.body, 'Excellent brackets, shipped fast.')
    assert.equal(shown.reviewer, 'customer U.')
    assert.notInclude(JSON.stringify(list.body()), customer.user.email)

    await expectStatus(rate(client, customer.session, order.uuid, { stars: 4 }), 409)
  })

  test('only a delivered order, by its customer, within 60 days', async ({ client }) => {
    const parties = await paidManualOrder(client)
    await expectStatus(rate(client, parties.customer.session, parties.orderUuid, { stars: 5 }), 422)

    // Each order goes through the (rate-limited) instant-quote checkout endpoints.
    await limiter.clear(['memory'])
    const late = await deliveredManualOrder(client, 61)
    await expectStatus(rate(client, late.customer.session, late.order.uuid, { stars: 5 }), 422)

    const stranger = await verifiedCustomer(client)
    await limiter.clear(['memory'])
    const fresh = await deliveredManualOrder(client)
    await expectStatus(rate(client, stranger.session, fresh.order.uuid, { stars: 1 }), 404)
  })

  test("an instant-quote order's text is staff-only - never public, not even to the vendor", async ({
    client,
    assert,
  }) => {
    const customer = await verifiedCustomer(client)
    const vendor = await activeVendor(client)
    const order = await deliveredInstantOrder(customer.customer, vendor.vendor)

    const response = await rate(client, customer.session, order.uuid, {
      stars: 4,
      body: 'Good part, slightly rough finish.',
    })
    response.assertStatus(201)
    assert.equal(dataOf(response).bodyVisibility, 'staff_only')

    const list = await client.get(`/v1/vendors/${vendor.vendor.profileSlug}/ratings`)
    const [shown] = dataOf(list).ratings
    assert.equal(shown.stars, 4)
    assert.isNull(shown.body)
    assert.isNull(shown.reviewer)

    const own = await client.get('/v1/vendor/ratings').withSession(vendor.session)
    assert.isNull(dataOf(own)[0].body)
  })

  test('text with contact details is refused and nothing is kept', async ({ client, assert }) => {
    const { customer, vendor, order } = await deliveredManualOrder(client)
    const response = await rate(client, customer.session, order.uuid, {
      stars: 5,
      body: 'Great - email me at sam.customer@gmail.com for repeat work',
    })
    response.assertStatus(422)
    assert.equal(response.body().code, 'moderation_blocked')
    assert.lengthOf(await VendorRating.all(), 0)
    await vendor.vendor.refresh()
    assert.equal(vendor.vendor.ratingCount, 0)
  })

  test('a rating can be edited for 14 days, which updates the aggregate', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, order } = await deliveredManualOrder(client)
    await expectStatus(rate(client, customer.session, order.uuid, { stars: 2 }), 201)

    const edited = await client
      .patch(`/v1/orders/${order.uuid}/rating`)
      .withSession(customer.session)
      .json({ stars: 4, body: 'Sorted out after a reprint - thanks.' })
    edited.assertStatus(200)
    assert.isString(dataOf(edited).editedAt)
    await vendor.vendor.refresh()
    assert.equal(Number(vendor.vendor.ratingAverage), 4)

    await VendorRating.query().update({ rated_at: DateTime.now().minus({ days: 15 }).toSQL() })
    await expectStatus(
      client
        .patch(`/v1/orders/${order.uuid}/rating`)
        .withSession(customer.session)
        .json({ stars: 5 }),
      409
    )
  })

  test('the vendor replies once; a report a moderator upholds hides the rating', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, order } = await deliveredManualOrder(client)
    const { session: adminSession } = await signupAs(client, 'admin')
    const created = await rate(client, customer.session, order.uuid, {
      stars: 1,
      body: 'Never again.',
    })
    const ratingUuid = dataOf(created).uuid

    const reply = await client
      .post(`/v1/vendor/ratings/${ratingUuid}/reply`)
      .withSession(vendor.session)
      .json({ reply: 'Sorry to hear that - we reprinted and refunded shipping.' })
    reply.assertStatus(200)
    await expectStatus(
      client
        .post(`/v1/vendor/ratings/${ratingUuid}/reply`)
        .withSession(vendor.session)
        .json({ reply: 'Again' }),
      409
    )
    const list = await client.get(`/v1/vendors/${vendor.vendor.profileSlug}/ratings`)
    assert.include(dataOf(list).ratings[0].vendorReply, 'reprinted')

    await expectStatus(
      client
        .post(`/v1/vendor/ratings/${ratingUuid}/report`)
        .withSession(vendor.session)
        .json({ reason: 'This customer is a competitor' }),
      204
    )
    const report = await ModerationCase.query()
      .where('subjectType', 'vendor_rating')
      .where('source', 'report')
      .firstOrFail()
    const blocked = await client
      .post(`/v1/admin/moderation/cases/${report.uuid}/block`)
      .withSession(adminSession)
      .json({})
    blocked.assertStatus(200)

    const rating = await VendorRating.findByOrFail('uuid', ratingUuid)
    assert.equal(rating.status, 'hidden')
    await vendor.vendor.refresh()
    assert.equal(vendor.vendor.ratingCount, 0)
    const after = await client.get(`/v1/vendors/${vendor.vendor.profileSlug}/ratings`)
    assert.lengthOf(dataOf(after).ratings, 0)
  })

  test("a restricted customer's text waits for a moderator before it's shown", async ({
    client,
    assert,
  }) => {
    const { customer, vendor, order } = await deliveredManualOrder(client)
    const { session: adminSession } = await signupAs(client, 'admin')
    await MessagingRiskProfile.create({ customerId: customer.customer.id, trustTier: 'restricted' })

    const created = await rate(client, customer.session, order.uuid, {
      stars: 5,
      body: 'Lovely work.',
    })
    assert.equal(dataOf(created).bodyStatus, 'pending_review')
    const list = await client.get(`/v1/vendors/${vendor.vendor.profileSlug}/ratings`)
    assert.isNull(dataOf(list).ratings[0].body)

    const moderationCase = await ModerationCase.query()
      .where('subjectType', 'vendor_rating')
      .firstOrFail()
    assert.equal((moderationCase.details as any).part, 'body')
    await expectStatus(
      client
        .post(`/v1/admin/moderation/cases/${moderationCase.uuid}/approve`)
        .withSession(adminSession)
        .json({}),
      200
    )
    const shown = await client.get(`/v1/vendors/${vendor.vendor.profileSlug}/ratings`)
    assert.equal(dataOf(shown).ratings[0].body, 'Lovely work.')
  })

  test('vendors rate customers privately; low ratings from two vendors open a case', async ({
    client,
    assert,
  }) => {
    const customer = await verifiedCustomer(client)
    const first = await activeVendor(client, 'First Shop')
    const second = await activeVendor(client, 'Second Shop')
    const pending = await acceptedOrder(customer.customer, first.vendor, 'shipped')
    await expectStatus(
      client
        .post(`/v1/vendor/orders/${pending.uuid}/customer-rating`)
        .withSession(first.session)
        .json({ stars: 1 }),
      422
    )

    const one = await deliveredInstantOrder(customer.customer, first.vendor)
    const two = await deliveredInstantOrder(customer.customer, second.vendor)
    await expectStatus(
      client
        .post(`/v1/vendor/orders/${one.uuid}/customer-rating`)
        .withSession(first.session)
        .json({ stars: 2, note: 'Changed the spec three times after acceptance' }),
      201
    )
    await expectStatus(
      client
        .post(`/v1/vendor/orders/${one.uuid}/customer-rating`)
        .withSession(first.session)
        .json({ stars: 3 }),
      409
    )
    // Another vendor can't rate this vendor's order.
    await expectStatus(
      client
        .post(`/v1/vendor/orders/${one.uuid}/customer-rating`)
        .withSession(second.session)
        .json({ stars: 1 }),
      404
    )
    assert.lengthOf(await ModerationCase.query().where('source', 'behavioral'), 0)

    await expectStatus(
      client
        .post(`/v1/vendor/orders/${two.uuid}/customer-rating`)
        .withSession(second.session)
        .json({ stars: 1 }),
      201
    )
    assert.lengthOf(await CustomerRating.all(), 2)
    const flagged = await ModerationCase.query().where('source', 'behavioral').firstOrFail()
    assert.equal(flagged.customerId, customer.customer.id)
    assert.equal((flagged.details as any).pattern, 'low_ratings_from_vendors')
  })

  test('a burst of 5-star ratings from new accounts opens a case', async ({ client, assert }) => {
    const vendor = await activeVendor(client)
    for (let i = 0; i < 3; i++) {
      const customer = await verifiedCustomer(client)
      const order = await deliveredInstantOrder(customer.customer, vendor.vendor)
      await expectStatus(rate(client, customer.session, order.uuid, { stars: 5 }), 201)
    }
    const burst = await ModerationCase.query().where('source', 'behavioral').firstOrFail()
    assert.equal(burst.vendorId, vendor.vendor.id)
    assert.equal((burst.details as any).pattern, 'five_star_burst_from_new_accounts')
  })
})

test.group('Vendor ratings | requests and guest links', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    clearRuleConfigCache()
    return async () => {
      mail.restore()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('requests go out on days 3, 7 and 14, and stop once rated', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const customer = await verifiedCustomer(client)
    const vendor = await activeVendor(client)
    const order = await deliveredInstantOrder(customer.customer, vendor.vendor, 2)

    assert.equal(await sendRatingRequests(), 0)
    assert.equal(await sendRatingRequests(DateTime.now().plus({ days: 1 })), 1)
    mails.assertSent(RatingRequestNotification, ({ message }) => message.hasTo(customer.user.email))
    assert.equal(await sendRatingRequests(DateTime.now().plus({ days: 1 })), 0)
    assert.equal(await sendRatingRequests(DateTime.now().plus({ days: 5 })), 1)
    await order.refresh()
    assert.equal(order.ratingRequestCount, 2)

    await expectStatus(rate(client, customer.session, order.uuid, { stars: 5 }), 201)
    assert.equal(await sendRatingRequests(DateTime.now().plus({ days: 12 })), 0)
  })

  test('a guest rates with the signed link: stars only, and a tampered link is refused', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const guest = await Customer.create({ uuid: string.uuid(), email: 'guest@example.com' })
    const vendor = await activeVendor(client)
    const order = await deliveredInstantOrder(guest, vendor.vendor, 3)

    assert.equal(await sendRatingRequests(), 1)
    mails.assertSent(RatingRequestNotification, ({ message }) => message.hasTo('guest@example.com'))

    // A signed path the typed client can't infer a route from.
    const untyped = client as any
    const path = signedGuestRatingPath(order)
    await expectStatus(untyped.post(`${path}x`).json({ stars: 4 }), 403)
    const response = await untyped.post(path).json({ stars: 4, body: 'ignored for guests' })
    response.assertStatus(201)
    const rating = await VendorRating.findByOrFail('orderId', order.id)
    assert.equal(rating.stars, 4)
    assert.isNull(rating.body)
  })
})

test.group('Vendor directory | similar vendors', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    fakeGeoClient.reset()
    return async () => {
      fakeGeoClient.reset()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('up to 4 vendors with the same service, nearest first, without ones already contacted', async ({
    client,
    assert,
  }) => {
    const subject = await listedVendor({ city: 'austin' })
    const near = await listedVendor({ city: 'roundRock' })
    const mid = await listedVendor({ city: 'sanAntonio' })
    const far = await listedVendor({ city: 'dallas' })
    const farther = await listedVendor({ city: 'seattle' })
    const contacted = await listedVendor({ city: 'austin' })

    const anonymous = await client.get(`/v1/vendors/${subject.profileSlug}/similar`)
    anonymous.assertStatus(200)
    const anonymousUuids = dataOf(anonymous).map((card: any) => card.uuid)
    assert.lengthOf(anonymousUuids, 4)
    assert.notInclude(anonymousUuids, subject.uuid)
    assert.notInclude(anonymousUuids, farther.uuid)

    const customer = await verifiedCustomer(client)
    await expectStatus(startInquiry(client, customer.session, contacted), 201)
    const personal = await client
      .get(`/v1/vendors/${subject.profileSlug}/similar`)
      .withSession(customer.session)
    assert.deepEqual(
      dataOf(personal).map((card: any) => card.uuid),
      [near.uuid, mid.uuid, far.uuid, farther.uuid]
    )
  })
})

test.group('Legacy imports', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    clearRuleConfigCache()
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('ratings are matched to vendors by email, moderated, counted and imported once', async ({
    assert,
  }) => {
    const user = await User.create({
      uuid: string.uuid(),
      email: 'Shop@Example.com',
      password: 'password123',
      role: 'vendor',
    })
    const vendor = await Vendor.create({ uuid: string.uuid(), userId: user.id, status: 'active' })
    const rows = [
      {
        legacyId: 1,
        makerEmail: 'shop@example.com',
        stars: 5,
        body: 'Fantastic quality',
        vendorReply: 'Thank you!',
        vendorRepliedAt: '2024-05-03T10:00:00Z',
        createdAt: '2024-05-01T09:00:00Z',
        reviewerName: 'Sam C.',
        customerRef: 456,
        orderRef: 789,
      },
      {
        legacyId: 2,
        makerEmail: 'shop@example.com',
        stars: 3,
        body: 'Call me on 415-555-0123 next time',
        createdAt: '2024-06-01T09:00:00Z',
      },
      { legacyId: 3, makerEmail: 'gone@example.com', stars: 4, createdAt: '2024-06-02T09:00:00Z' },
      { legacyId: 4, makerEmail: 'shop@example.com', stars: 9, createdAt: '2024-06-03T09:00:00Z' },
    ]

    const dryRun = await importLegacyRatings(rows, { dryRun: true })
    assert.equal(dryRun.imported, 2)
    assert.lengthOf(await VendorRating.all(), 0)

    const summary = await importLegacyRatings(rows)
    assert.equal(summary.imported, 2)
    assert.deepEqual(summary.unmatchedMakers, ['gone@example.com'])
    assert.equal(summary.invalid.length, 1)
    assert.equal(summary.hiddenText, 1)

    const first = await VendorRating.findByOrFail('legacyReference', 'rating:1')
    assert.equal(first.source, 'legacy')
    assert.equal(first.bodyStatus, 'approved')
    assert.equal(first.vendorReplyStatus, 'approved')
    assert.equal(first.ratedAt.toISODate(), '2024-05-01')
    assert.deepEqual(first.legacyDetails, { customerRef: '456', orderRef: '789' })
    const second = await VendorRating.findByOrFail('legacyReference', 'rating:2')
    assert.equal(second.bodyStatus, 'rejected')

    await vendor.refresh()
    assert.equal(vendor.ratingCount, 2)
    assert.equal(Number(vendor.ratingAverage), 4)

    const again = await importLegacyRatings(rows)
    assert.equal(again.imported, 0)
    assert.equal(again.alreadyImported, 2)
    assert.lengthOf(await VendorRating.all(), 2)
  })

  test('city pages: names, slugs and postal codes; ZIP-suffixed slugs fold into their city', async ({
    assert,
  }) => {
    assert.deepEqual(foldLegacySlug('Tacoma-WA-98465'), { slug: 'tacoma-wa', zip: '98465' })
    assert.deepEqual(foldLegacySlug('Austin-TX'), { slug: 'austin-tx', zip: null })

    const rows = [
      { slug: 'Tacoma-WA', city: 'Tacoma', state: 'WA', country: 'US', postalCodes: ['98402'] },
      { slug: 'Tacoma-WA-98465', city: 'Tacoma', state: 'WA', country: 'US' },
      { slug: 'Austin-TX', city: 'Austin', state: 'TX', country: 'us', postalCodes: ['78701'] },
      { slug: '', city: 'Nowhere', country: 'US' },
    ]
    const summary = await importLegacyServiceLocations(rows)
    assert.equal(summary.created, 2)
    assert.equal(summary.existing, 1)
    assert.equal(summary.postalCodesAdded, 3)
    assert.lengthOf(summary.invalid, 1)

    const tacoma = await ServiceLocation.findByOrFail('slug', 'tacoma-wa')
    assert.isFalse(tacoma.isIndexable)
    assert.isNull(tacoma.placeId)
    const codes = await ServiceLocationPostalCode.query()
      .where('serviceLocationId', tacoma.id)
      .orderBy('postalCode', 'asc')
    assert.deepEqual(
      codes.map((code) => code.postalCode),
      ['98402', '98465']
    )

    const again = await importLegacyServiceLocations(rows)
    assert.equal(again.created, 0)
    assert.equal(again.postalCodesAdded, 0)
    assert.lengthOf(await ServiceLocation.all(), 2)
  })
})

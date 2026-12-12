import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { DateTime } from 'luxon'
import Customer from '#models/customer'
import Order from '#models/order'
import Project from '#models/project'
import VendorRating from '#models/vendor_rating'
import { RatingError, rateCustomer, submitRating } from '#services/vendor_rating_service'
import { dualUser } from '#tests/helpers/identity'
import { activeVendor, dataOf, startInquiry, verifiedCustomer } from '#tests/helpers/messaging'
import { listedVendorAttributes } from '#tests/helpers/vendors'

/** The active role decides which side of their threads a dual user sees (conversation_access_service.ts). */
test.group('Identity | messaging by role', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    await limiter.clear()
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('a dual user sees only buyer threads as a customer and only vendor threads as a vendor', async ({
    client,
    assert,
  }) => {
    const dual = await dualUser(client)
    dual.vendor.merge(listedVendorAttributes())
    await dual.vendor.save()

    // Buying from someone else...
    const seller = await activeVendor(client, 'Seller Print')
    const bought = await startInquiry(
      client,
      dual.customerSession,
      seller.vendor,
      'Hi there',
      'Buying'
    )
    bought.assertStatus(201)
    // ...and selling to someone else.
    const buyer = await verifiedCustomer(client)
    const sold = await startInquiry(client, buyer.session, dual.vendor, 'Hello', 'Selling')
    sold.assertStatus(201)
    const buyingUuid = dataOf(bought).conversation.uuid
    const sellingUuid = dataOf(sold).conversation.uuid

    const asCustomer = await client.get('/v1/conversations').withSession(dual.customerSession)
    asCustomer.assertStatus(200)
    assert.deepEqual(
      (dataOf(asCustomer) as any[]).map((row) => row.uuid),
      [buyingUuid]
    )

    const asVendor = await client.get('/v1/conversations').withSession(dual.vendorSession)
    asVendor.assertStatus(200)
    assert.deepEqual(
      (dataOf(asVendor) as any[]).map((row) => row.uuid),
      [sellingUuid]
    )

    // The other role's thread is a 404 until they switch.
    await client
      .get(`/v1/conversations/${sellingUuid}`)
      .withSession(dual.customerSession)
      .then((response: any) => response.assertStatus(404))
    await client
      .get(`/v1/conversations/${sellingUuid}`)
      .withSession(dual.vendorSession)
      .then((response: any) => response.assertStatus(200))
  })
})

/** Nobody rates themselves (vendor_rating_service.ts, identity_service.ts#isSameParty). */
test.group('Identity | self-ratings', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  async function deliveredOrder(customer: Customer, vendorId: number) {
    const project = await Project.create({
      uuid: string.uuid(),
      customerId: customer.id,
      status: 'ordered',
    })
    return Order.create({
      uuid: string.uuid(),
      customerId: customer.id,
      projectId: project.id,
      vendorId,
      orderNumber: `ORD-${string.generateRandom(10).toUpperCase()}`,
      subtotal: '100.00',
      tax: '8.00',
      total: '108.00',
      status: 'delivered',
      deliveredAt: DateTime.now().minus({ days: 1 }),
      shippingMethod: 'free',
      shippingFeeAmount: '0.00',
      productionTimeBusinessDays: 5,
      productionTimeFeeAmount: '0.00',
    })
  }

  test('a same-party order cannot be rated either way', async ({ client, assert }) => {
    const dual = await dualUser(client)
    const order = await deliveredOrder(dual.customer, dual.vendor.id)

    await assert.rejects(() => submitRating(order, { stars: 5 }), RatingError)
    await assert.rejects(() => submitRating(order, { stars: 5 }, { guest: true }), RatingError)
    await assert.rejects(() => rateCustomer(order, dual.vendor, { stars: 5 }), RatingError)
    assert.lengthOf(await VendorRating.all(), 0)

    const response = await client
      .post(`/v1/orders/${order.uuid}/rating`)
      .withSession(dual.customerSession)
      .json({ stars: 5 })
    response.assertStatus(422)
  })

  test('a guest order under the vendor user email cannot rate that vendor', async ({
    client,
    assert,
  }) => {
    const dual = await dualUser(client)
    const guest = await Customer.create({ uuid: string.uuid(), email: dual.user.email })
    const order = await deliveredOrder(guest, dual.vendor.id)

    await assert.rejects(() => submitRating(order, { stars: 5 }, { guest: true }), RatingError)
  })
})

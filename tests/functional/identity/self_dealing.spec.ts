import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import CheckoutSession from '#models/checkout_session'
import Conversation from '#models/conversation'
import Customer from '#models/customer'
import Order from '#models/order'
import Payment from '#models/payment'
import Quote from '#models/quote'
import Vendor from '#models/vendor'
import VendorPayout from '#models/vendor_payout'
import { acceptOrder, VendorNotEligibleError } from '#services/order_acceptance_service'
import { createManualProject, ManualProjectError } from '#services/manual_project_service'
import { authorizeCheckoutSession, SelfDealingError } from '#services/checkout_service'
import { fakePaymentGateway } from '#services/payment_gateway_service'
import { fakeTaxCalculator } from '#services/tax_calculator_service'
import {
  dualUser,
  openInstantOrder,
  readyToAccept,
  seedOrderRoutingConfig,
} from '#tests/helpers/identity'
import { manualProject, sentQuote, dataOf } from '#tests/helpers/manual_quotes'
import { activeVendor, startInquiry } from '#tests/helpers/messaging'
import { makePayoutReady } from '#tests/helpers/payouts'
import { activeVendorAttributes, listedVendorAttributes } from '#tests/helpers/vendors'

/**
 * The core guarantee of identity-from-records: one user can be a customer
 * and a vendor, but never fulfils their own order (identity_service.ts
 * #isSameParty, guarded where orders.vendor_id is set and upstream of it).
 */
test.group('Identity | self-dealing', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    await limiter.clear()
    fakePaymentGateway.reset()
    fakeTaxCalculator.reset()
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('a vendor never sees or accepts an order they placed as a customer', async ({
    client,
    assert,
  }) => {
    await seedOrderRoutingConfig()
    const dual = await dualUser(client)
    const { order, payment } = await openInstantOrder(dual.customer)
    await readyToAccept(dual.vendor, order)

    const listed = await client.get('/v1/vendor/orders').withSession(dual.vendorSession)
    listed.assertStatus(200)
    assert.notInclude(
      (dataOf(listed) as any[]).map((row) => row.uuid),
      order.uuid
    )

    const accept = await client
      .patch(`/v1/vendor/orders/${order.uuid}/accept`)
      .withSession(dual.vendorSession)
    accept.assertStatus(403)

    await order.refresh()
    assert.equal(order.status, 'open')
    assert.isNull(order.vendorId)
    await payment.refresh()
    // Never captured - the hold just runs out as normal.
    assert.equal(payment.status, 'authorized')
    assert.lengthOf(await VendorPayout.all(), 0)
    assert.lengthOf(await Conversation.query().where('orderId', order.id), 0)
  })

  test('another vendor can still accept that order', async ({ client, assert }) => {
    await seedOrderRoutingConfig()
    const dual = await dualUser(client)
    const { order, payment } = await openInstantOrder(dual.customer)
    await readyToAccept(dual.vendor, order)
    const other = await activeVendor(client, 'Other Print')
    await readyToAccept(other.vendor, order)

    await client
      .patch(`/v1/vendor/orders/${order.uuid}/accept`)
      .withSession(dual.vendorSession)
      .then((response: any) => response.assertStatus(403))

    const accepted = await client
      .patch(`/v1/vendor/orders/${order.uuid}/accept`)
      .withSession(other.session)
    accepted.assertStatus(200)

    await order.refresh()
    assert.equal(order.vendorId, other.vendor.id)
    await payment.refresh()
    assert.equal(payment.status, 'captured')
  })

  test("a guest order under the vendor user's own email is refused the same way", async ({
    client,
    assert,
  }) => {
    await seedOrderRoutingConfig()
    const dual = await dualUser(client)
    const guest = await Customer.create({
      uuid: string.uuid(),
      email: dual.user.email.toUpperCase(),
    })
    const { order } = await openInstantOrder(guest)
    await readyToAccept(dual.vendor, order)

    const accept = await client
      .patch(`/v1/vendor/orders/${order.uuid}/accept`)
      .withSession(dual.vendorSession)
    accept.assertStatus(403)

    await order.refresh()
    assert.isNull(order.vendorId)
  })

  test('acceptOrder refuses on its own, not just through eligibility', async ({
    client,
    assert,
  }) => {
    await seedOrderRoutingConfig()
    const dual = await dualUser(client)
    const { order } = await openInstantOrder(dual.customer)
    await readyToAccept(dual.vendor, order)

    await assert.rejects(
      () => acceptOrder(order, dual.vendor, dual.user.id),
      VendorNotEligibleError
    )
    await order.refresh()
    assert.isNull(order.vendorId)
  })

  test('a vendor cannot open an inquiry with themselves', async ({ client, assert }) => {
    const dual = await dualUser(client)
    dual.vendor.merge(listedVendorAttributes())
    await dual.vendor.save()

    const response = await startInquiry(client, dual.customerSession, dual.vendor)

    response.assertStatus(422)
    assert.lengthOf(await Conversation.all(), 0)
  })

  test('a manual project or quote for your own customer account is refused', async ({
    client,
    assert,
  }) => {
    // A real inquiry between two people, then re-pointed at the vendor's own
    // customer record - the shape a self-pairing would have.
    const { vendor, conversation, project } = await manualProject(client)
    const ownCustomer = await Customer.firstOrCreate(
      { userId: vendor.user.id },
      { uuid: string.uuid(), userId: vendor.user.id }
    )

    conversation.customerId = ownCustomer.id
    await conversation.save()
    await assert.rejects(
      () => createManualProject(vendor.vendor, conversation, {}, vendor.user.id),
      ManualProjectError
    )

    project.customerId = ownCustomer.id
    await project.save()
    const drafted = await client
      .post(`/v1/vendor/projects/${project.uuid}/quotes`)
      .withSession(vendor.session)
      .json({
        lines: [{ lineKind: 'part', description: 'Part', quantity: 1, unitPrice: '10.00' }],
        quotedDestinationCountry: 'US',
        quotedDestinationPostalCode: '94110',
      })
    drafted.assertStatus(201)
    const sent = await client
      .post(`/v1/vendor/projects/${project.uuid}/quotes/${dataOf(drafted).uuid}/send`)
      .withSession(vendor.session)
      .json({})
    sent.assertStatus(409)
  })

  test('paying a manual quote from your own vendor account never reaches the gateway', async ({
    client,
    assert,
  }) => {
    const { customer, project, quote } = await configuredManualQuote(client)
    await repointToOwnVendor(quote, customer.user.id)

    const paid = await payQuote(client, customer.session, project.uuid, quote.uuid)

    paid.assertStatus(409)
    assert.lengthOf(await Payment.all(), 0)
    assert.lengthOf(await Order.all(), 0)
  })

  test('the finalize backstop releases the hold if a self-pairing gets past the pre-checks', async ({
    client,
    assert,
  }) => {
    const { customer, project, quote } = await configuredManualQuote(client)
    // The card needs 3D Secure, so the attempt pauses after the pre-checks...
    fakePaymentGateway.requireActionOnNextAuthorize()
    const first = await payQuote(client, customer.session, project.uuid, quote.uuid)
    first.assertStatus(202)
    const pending = await Payment.firstOrFail()

    // ...and the quote's vendor is the customer's own account by the time it resumes.
    await repointToOwnVendor(quote, customer.user.id)
    fakePaymentGateway.completeAction(pending.transactionId!, 'authorized')
    const checkoutSession = await CheckoutSession.findOrFail(pending.checkoutSessionId)

    await assert.rejects(
      () => authorizeCheckoutSession(checkoutSession, quote, 'stripe'),
      SelfDealingError
    )
    assert.lengthOf(await Order.all(), 0)
    await pending.refresh()
    assert.notEqual(pending.status, 'authorized')
    assert.notEqual(pending.status, 'captured')
    const held = await fakePaymentGateway
      .retrieve(pending.transactionId!, {
        expectedAmount: quote.total,
      })
      .catch(() => null)
    assert.notEqual(held?.status, 'authorized')
  })
})

/** A sent manual quote between two different people, configured and ready to pay. */
async function configuredManualQuote(client: any) {
  const { customer, vendor, project } = await manualProject(client)
  const sent = await sentQuote(client, vendor.session, project)
  const configured = await client
    .patch(`/v1/projects/${project.uuid}/quotes/${sent.uuid}/configure`)
    .withSession(customer.session)
    .json({
      shippingRecipientName: 'Sam Customer',
      shippingLine1: '500 Valencia St',
      shippingCity: 'San Francisco',
      shippingState: 'CA',
      shippingPostalCode: '94110',
    })
  configured.assertStatus(200)
  const quote = await Quote.findByOrFail('uuid', sent.uuid)
  return { customer, vendor, project, quote }
}

/** Points the quote at a vendor record belonging to the paying customer's own user. */
async function repointToOwnVendor(quote: Quote, userId: number) {
  const ownVendor = await Vendor.create({
    uuid: string.uuid(),
    userId,
    ...activeVendorAttributes(),
  })
  await makePayoutReady(ownVendor)
  quote.vendorId = ownVendor.id
  await quote.save()
}

function payQuote(client: any, session: any, projectUuid: string, quoteUuid: string) {
  return client
    .post(`/v1/projects/${projectUuid}/quotes/${quoteUuid}/pay`)
    .withSession(session)
    .json({ provider: 'stripe', providerToken: 'pm_card_visa' })
}

import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import MessagingRiskProfile from '#models/messaging_risk_profile'
import Order from '#models/order'
import Payment from '#models/payment'
import Project from '#models/project'
import User from '#models/user'
import { effectiveTrustTier } from '#services/messaging_risk_service'
import { fakePaymentGateway } from '#services/payment_gateway_service'
import { fakeTaxCalculator } from '#services/tax_calculator_service'
import { dualUser } from '#tests/helpers/identity'
import { manualProject, sentQuote } from '#tests/helpers/manual_quotes'
import { activeVendor, startInquiry } from '#tests/helpers/messaging'
import { listedVendorAttributes, signupAs } from '#tests/helpers/vendors'

/** Suspension is account-wide: it follows the user into both roles (account_suspension_service.ts). */
test.group('Identity | account suspension', (group) => {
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

  test('suspending a vendor suspends their customer side too, and reinstating restores both', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const dual = await dualUser(client)
    const project = await Project.create({
      uuid: string.uuid(),
      customerId: dual.customer.id,
      status: 'draft',
    })
    const other = await activeVendor(client, 'Other Print')
    other.vendor.merge(listedVendorAttributes())
    await other.vendor.save()

    const suspended = await client
      .post(`/v1/admin/vendors/${dual.vendor.uuid}/suspend`)
      .withSession(admin.session)
      .json({ reason: 'Chargebacks' })
    suspended.assertStatus(200)

    await dual.user.refresh()
    await dual.vendor.refresh()
    assert.isTrue(dual.user.isSuspended)
    assert.equal(dual.user.suspensionReason, 'Chargebacks')
    assert.equal(dual.vendor.status, 'suspended')

    // Switching to the customer role doesn't get around it.
    const quote = await client
      .post(`/v1/projects/${project.uuid}/quotes`)
      .withSession(dual.customerSession)
      .json({ items: [{ projectFileUuid: string.uuid(), quantity: 1 }] })
    quote.assertStatus(403)
    assert.equal((quote.body() as any).code, 'account_suspended')

    const inquiry = await startInquiry(client, dual.customerSession, other.vendor)
    inquiry.assertStatus(403)
    assert.equal((inquiry.body() as any).code, 'account_suspended')

    const profile = await client.get('/v1/account/profile').withSession(dual.customerSession)
    profile.assertStatus(200)
    assert.isTrue((profile.body() as any).data.suspended)

    const reinstated = await client
      .post(`/v1/admin/vendors/${dual.vendor.uuid}/reinstate`)
      .withSession(admin.session)
    reinstated.assertStatus(200)
    await dual.user.refresh()
    await dual.vendor.refresh()
    assert.isFalse(dual.user.isSuspended)
    assert.equal(dual.vendor.status, 'active')

    const again = await startInquiry(client, dual.customerSession, other.vendor)
    again.assertStatus(201)
  })

  test('a suspended customer cannot pay, and the gateway is never called', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const { customer, vendor, project } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)
    // Untyped client, as in tests/helpers/manual_quotes.ts.
    const configured = await (client as any)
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

    const suspended = await client
      .post(`/v1/admin/users/${customer.user.uuid}/suspend`)
      .withSession(admin.session)
      .json({ reason: 'Fraud review' })
    suspended.assertStatus(200)
    assert.isNotNull((suspended.body() as any).data.suspendedAt)

    const paid = await client
      .post(`/v1/projects/${project.uuid}/quotes/${sent.uuid}/pay`)
      .withSession(customer.session)
      .json({ provider: 'stripe', providerToken: 'pm_card_visa' })
    paid.assertStatus(403)
    assert.equal((paid.body() as any).code, 'account_suspended')
    assert.lengthOf(await Payment.all(), 0)
    assert.lengthOf(await Order.all(), 0)

    const reinstated = await client
      .post(`/v1/admin/users/${customer.user.uuid}/reinstate`)
      .withSession(admin.session)
    reinstated.assertStatus(200)
    const user = await User.findOrFail(customer.user.id)
    assert.isFalse(user.isSuspended)
  })

  test('the user endpoints are admin-only, and refuse a double suspend', async ({ client }) => {
    const admin = await signupAs(client, 'admin')
    const customer = await signupAs(client, 'customer')

    await client
      .post(`/v1/admin/users/${admin.user.uuid}/suspend`)
      .withSession(customer.session)
      .json({ reason: 'x' })
      .then((response: any) => response.assertStatus(403))

    await client
      .post(`/v1/admin/users/${customer.user.uuid}/suspend`)
      .withSession(admin.session)
      .json({ reason: 'x' })
      .then((response: any) => response.assertStatus(200))
    await client
      .post(`/v1/admin/users/${customer.user.uuid}/suspend`)
      .withSession(admin.session)
      .json({ reason: 'x' })
      .then((response: any) => response.assertStatus(409))
  })

  test("a messaging sanction on one side applies to the user's other side", async ({
    client,
    assert,
  }) => {
    const dual = await dualUser(client)
    await MessagingRiskProfile.create({
      customerId: dual.customer.id,
      trustTier: 'suspended',
      tierSource: 'manual',
    })

    assert.equal(await effectiveTrustTier({ vendorId: dual.vendor.id }), 'suspended')
    assert.equal(await effectiveTrustTier({ customerId: dual.customer.id }), 'suspended')

    // Another user's sanction stays theirs.
    const other = await activeVendor(client, 'Other Print')
    assert.notEqual(await effectiveTrustTier({ vendorId: other.vendor.id }), 'suspended')
  })
})

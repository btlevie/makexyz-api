import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import { DateTime } from 'luxon'
import AuditEvent from '#models/audit_event'
import Customer from '#models/customer'
import User from '#models/user'
import Vendor from '#models/vendor'
import { dualUser } from '#tests/helpers/identity'
import { activeVendorAttributes, makeAdmin, signupAs, withAdminAuth } from '#tests/helpers/vendors'

async function vendorOnlyUser() {
  const user = await User.create({
    uuid: string.uuid(),
    email: `vendor-${string.uuid()}@test.com`,
    password: 'password123',
  })
  const vendor = await Vendor.create({
    uuid: string.uuid(),
    userId: user.id,
    ...activeVendorAttributes(),
  })
  return { user, vendor }
}

function login(client: any, email: string, role?: 'customer' | 'vendor') {
  return client
    .post('/v1/auth/login')
    .json({ email, password: 'password123', ...(role ? { role } : {}) })
}

/** One active role per session (identity_service.ts), checked against records on every request. */
test.group('Identity | active role', (group) => {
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

  test('login lands a vendor-only user in the vendor role', async ({ client, assert }) => {
    const { user } = await vendorOnlyUser()

    const response = await login(client, user.email)

    response.assertStatus(200)
    const data = (response.body() as any).data
    assert.equal(data.user.activeRole, 'vendor')
    assert.deepEqual(data.user.availableRoles, ['vendor'])

    const orders = await client.get('/v1/vendor/orders').withSession(response.session())
    orders.assertStatus(200)
  })

  test('a vendor-only user has no customer role to switch to until they have a customer record', async ({
    client,
    assert,
  }) => {
    const { user } = await vendorOnlyUser()

    const asCustomer = await login(client, user.email, 'customer')
    asCustomer.assertStatus(200)
    assert.equal((asCustomer.body() as any).data.user.activeRole, 'vendor')

    const refused = await client
      .put('/v1/account/role')
      .withSession(asCustomer.session())
      .json({ role: 'customer' })
    refused.assertStatus(403)
    assert.equal((refused.body() as any).code, 'role_not_available')

    await Customer.create({ uuid: string.uuid(), userId: user.id })
    const switched = await client
      .put('/v1/account/role')
      .withSession(asCustomer.session())
      .json({ role: 'customer' })
    switched.assertStatus(200)
    assert.deepEqual((switched.body() as any).data.availableRoles, ['customer', 'vendor'])
    assert.equal((switched.body() as any).data.activeRole, 'customer')
  })

  test('login lands a dual user in the customer role, unless they ask for vendor', async ({
    client,
    assert,
  }) => {
    const dual = await dualUser(client)

    const plain = await login(client, dual.user.email)
    assert.equal((plain.body() as any).data.user.activeRole, 'customer')

    const asVendor = await login(client, dual.user.email, 'vendor')
    assert.equal((asVendor.body() as any).data.user.activeRole, 'vendor')
  })

  test('asking to log in as a vendor without a vendor record falls back to customer', async ({
    client,
    assert,
  }) => {
    const { user } = await signupAs(client, 'customer')

    const response = await login(client, user.email, 'vendor')

    response.assertStatus(200)
    assert.equal((response.body() as any).data.user.activeRole, 'customer')
    assert.deepEqual((response.body() as any).data.user.availableRoles, ['customer'])
  })

  test('each role reaches only its own routes, with a wrong_role code', async ({
    client,
    assert,
  }) => {
    const dual = await dualUser(client)

    const vendorAsCustomer = await client.get('/v1/vendor/orders').withSession(dual.customerSession)
    vendorAsCustomer.assertStatus(403)
    assert.equal((vendorAsCustomer.body() as any).code, 'wrong_role')
    assert.equal((vendorAsCustomer.body() as any).requiredRole, 'vendor')

    const customerAsVendor = await client.get('/v1/account/orders').withSession(dual.vendorSession)
    customerAsVendor.assertStatus(403)
    assert.equal((customerAsVendor.body() as any).code, 'wrong_role')

    const inquiry = await client
      .post(`/v1/vendors/${string.uuid()}/inquiries`)
      .withSession(dual.vendorSession)
      .json({ subject: 'x', body: 'x', clientMessageId: string.uuid() })
    inquiry.assertStatus(403)

    await client
      .get('/v1/vendor/orders')
      .withSession(dual.vendorSession)
      .then((response: any) => response.assertStatus(200))
    await client
      .get('/v1/account/orders')
      .withSession(dual.customerSession)
      .then((response: any) => response.assertStatus(200))
  })

  test('switching role is audited, and needs the record', async ({ client, assert }) => {
    const dual = await dualUser(client)

    const toVendor = await client
      .put('/v1/account/role')
      .withSession(dual.customerSession)
      .json({ role: 'vendor' })
    toVendor.assertStatus(200)
    assert.equal((toVendor.body() as any).data.activeRole, 'vendor')
    toVendor.assertSession('activeRole', 'vendor')

    const events = await AuditEvent.query().where('entityType', 'user')
    assert.lengthOf(events, 1)
    assert.equal(events[0].payload.action, 'role_switched')

    const { session } = await signupAs(client, 'customer')
    const refused = await client
      .put('/v1/account/role')
      .withSession(session)
      .json({ role: 'vendor' })
    refused.assertStatus(403)
    assert.equal((refused.body() as any).code, 'role_not_available')
  })

  test('a vendor role whose record is gone falls back to customer on the next request', async ({
    client,
    assert,
  }) => {
    const dual = await dualUser(client)
    await dual.vendor.delete()

    const vendorRoute = await client.get('/v1/vendor/orders').withSession(dual.vendorSession)
    vendorRoute.assertStatus(403)

    const profile = await client.get('/v1/account/profile').withSession(dual.vendorSession)
    profile.assertStatus(200)
    assert.equal((profile.body() as any).data.activeRole, 'customer')
  })

  test('admin comes from an active admins row, never from a role', async ({ client }) => {
    const customer = await signupAs(client, 'customer')
    await client
      .get('/v1/admin/vendors')
      .withSession(customer.session)
      .then((response: any) => response.assertStatus(403))

    const dual = await dualUser(client)
    await client
      .get('/v1/admin/vendors')
      .withSession(dual.vendorSession)
      .then((response: any) => response.assertStatus(403))

    // The row needs an admin-portal Google sign-in too (admin_google.spec.ts).
    const admin = await makeAdmin(customer.user)
    const adminSession = withAdminAuth(customer.session, customer.user)
    await client
      .get('/v1/admin/vendors')
      .withSession(adminSession)
      .then((response: any) => response.assertStatus(200))

    admin.revokedAt = DateTime.now()
    await admin.save()
    await client
      .get('/v1/admin/vendors')
      .withSession(adminSession)
      .then((response: any) => response.assertStatus(403))
  })
})

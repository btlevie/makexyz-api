import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import mail from '@adonisjs/mail/services/main'
import Customer from '#models/customer'
import Order from '#models/order'
import Project from '#models/project'
import Quote from '#models/quote'
import User from '#models/user'
import { signedClaimPath } from '#services/guest_claim_service'
import { dualUser } from '#tests/helpers/identity'
import { dataOf } from '#tests/helpers/messaging'
import { signupCustomer } from '#tests/helpers/signup'

const PASSWORD = 'password123'

async function customerAccount(client: any, email = `jane-${string.uuid()}@example.com`) {
  const response = await signupCustomer(client, {
    firstName: 'Jane',
    lastName: 'Doe',
    email,
    password: PASSWORD,
  })
  response.assertStatus(200)
  const user = await User.findByOrFail('email', email)
  const customer = await Customer.findByOrFail('userId', user.id)
  return { session: response.session(), user, customer, email }
}

async function orderFor(customer: Customer, status: Order['status']) {
  const project = await Project.create({
    uuid: string.uuid(),
    customerId: customer.id,
    status: 'ordered',
  })
  const quote = await Quote.create({
    uuid: string.uuid(),
    projectId: project.id,
    revision: 1,
    subtotal: '100.00',
    tax: '8.00',
    total: '108.00',
    status: 'accepted',
    generatedBy: 'system',
    destinationCountry: 'US',
    shippingMethod: 'free',
    shippingFeeAmount: '0.00',
    productionTimeBusinessDays: 5,
    productionTimeFeeAmount: '0.00',
  })
  return Order.create({
    uuid: string.uuid(),
    quoteId: quote.id,
    customerId: customer.id,
    projectId: project.id,
    orderNumber: `ORD-${string.generateRandom(10).toUpperCase()}`,
    subtotal: '100.00',
    tax: '8.00',
    total: '108.00',
    status,
    shippingMethod: 'free',
    shippingFeeAmount: '0.00',
    productionTimeBusinessDays: 5,
    productionTimeFeeAmount: '0.00',
  })
}

test.group('Account | deletion (archive)', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    mail.fake()
    await limiter.clear()
    return async () => {
      mail.restore()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('needs the current password', async ({ client, assert }) => {
    const { session, user } = await customerAccount(client)

    const response = await client
      .delete('/v1/account')
      .withSession(session)
      .json({ password: 'wrong-password' })

    response.assertStatus(422)
    await user.refresh()
    assert.isNull(user.archivedAt)
  })

  test('is refused while an order is still open', async ({ client, assert }) => {
    const { session, customer } = await customerAccount(client)
    const open = await orderFor(customer, 'in_progress')
    await orderFor(customer, 'delivered')

    const response = await client
      .delete('/v1/account')
      .withSession(session)
      .json({ password: PASSWORD })

    response.assertStatus(409)
    response.assertBodyContains({ code: 'open_orders', orders: [open.orderNumber] })
    await customer.refresh()
    assert.isNull(customer.archivedAt)
  })

  test('a customer-only account is archived, signed out, and can no longer sign in', async ({
    client,
    assert,
  }) => {
    const { session, user, customer, email } = await customerAccount(client)
    await orderFor(customer, 'delivered')

    const response = await client
      .delete('/v1/account')
      .withSession(session)
      .json({ password: PASSWORD })

    response.assertStatus(200)
    assert.isTrue(dataOf(response).userArchived)
    await user.refresh()
    await customer.refresh()
    assert.isNotNull(user.archivedAt)
    assert.isNotNull(customer.archivedAt)

    // An old copy of the session no longer authenticates.
    const profile = await client.get('/v1/account/profile').withSession(session)
    profile.assertStatus(401)

    const login = await client.post('/v1/auth/login').json({ email, password: PASSWORD })
    login.assertStatus(400)
  })

  test('signing up again with the email reactivates the account and its history', async ({
    client,
    assert,
  }) => {
    const { session, user, customer, email } = await customerAccount(client)
    const order = await orderFor(customer, 'delivered')
    const deleted = await client
      .delete('/v1/account')
      .withSession(session)
      .json({ password: PASSWORD })
    deleted.assertStatus(200)

    const again = await signupCustomer(client, {
      firstName: 'Janet',
      lastName: 'Doe',
      email,
      password: 'new-password',
    })

    again.assertStatus(200)
    assert.isTrue(dataOf(again).reactivated)
    assert.equal(dataOf(again).user.email, email)
    await user.refresh()
    await customer.refresh()
    assert.isNull(user.archivedAt)
    assert.isNull(customer.archivedAt)
    assert.equal(user.fullName, 'Janet Doe')
    assert.lengthOf(await User.query().where('email', email), 1)

    const orders = await client.get('/v1/account/orders').withSession(again.session())
    orders.assertStatus(200)
    assert.deepEqual(
      dataOf(orders).map((o: any) => o.orderNumber),
      [order.orderNumber]
    )

    const login = await client.post('/v1/auth/login').json({ email, password: 'new-password' })
    login.assertStatus(200)
  })

  test('a customer who is also a vendor loses only the customer side', async ({
    client,
    assert,
  }) => {
    const { user, customer, customerSession } = await dualUser(client)

    const response = await client
      .delete('/v1/account')
      .withSession(customerSession)
      .json({ password: PASSWORD })

    response.assertStatus(200)
    assert.isFalse(dataOf(response).userArchived)
    await user.refresh()
    await customer.refresh()
    assert.isNull(user.archivedAt)
    assert.isNotNull(customer.archivedAt)

    const profile = await client.get('/v1/account/profile').withSession(response.session())
    profile.assertStatus(200)
    assert.deepEqual(dataOf(profile).availableRoles, ['vendor'])
    assert.equal(dataOf(profile).activeRole, 'vendor')

    const orders = await client.get('/v1/account/orders').withSession(response.session())
    orders.assertStatus(403)

    const login = await client
      .post('/v1/auth/login')
      .json({ email: user.email, password: PASSWORD })
    login.assertStatus(200)
  })

  test("a vendor's guest-claim brings their archived customer side back", async ({
    client,
    assert,
  }) => {
    const { user, customer, customerSession } = await dualUser(client)
    const deleted = await client
      .delete('/v1/account')
      .withSession(customerSession)
      .json({ password: PASSWORD })
    deleted.assertStatus(200)

    const guest = await Customer.create({ uuid: string.uuid(), email: user.email })
    await Project.create({ uuid: string.uuid(), customerId: guest.id, status: 'draft' })

    const confirm = await client.post(signedClaimPath(guest, user)).withSession(deleted.session())
    confirm.assertStatus(200)

    await customer.refresh()
    assert.isNull(customer.archivedAt)
    assert.lengthOf(await Customer.query().where('userId', user.id), 1)
  })
})

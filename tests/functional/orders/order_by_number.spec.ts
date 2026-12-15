import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import Customer from '#models/customer'
import Order from '#models/order'
import Project from '#models/project'
import Quote from '#models/quote'
import User from '#models/user'
import { generateOrderNumber } from '#services/order_number_service'
import { issueGrant } from '#services/project_grant_service'
import { makeAdmin, withAdminAuth } from '#tests/helpers/vendors'
import { signupCustomer } from '#tests/helpers/signup'

async function placedOrder(customerId: number | null = null) {
  const project = await Project.create({
    uuid: string.uuid(),
    customerId,
    status: 'draft',
    source: 'instant_quote',
  })
  const order = await Order.create({
    uuid: string.uuid(),
    projectId: project.id,
    customerId,
    orderNumber: await generateOrderNumber(),
    subtotal: '100.00',
    tax: '8.00',
    total: '108.00',
    status: 'open',
  })
  return { project, order, grant: issueGrant(project) }
}

async function signup(client: any) {
  const email = `order-number-${string.uuid()}@test.com`
  const response = await signupCustomer(client, {
    firstName: 'Order',
    lastName: 'Number',
    email,
    password: 'password123',
  })
  response.assertStatus(200)
  const user = await User.findByOrFail('email', email)
  const customer = await Customer.findByOrFail('userId', user.id)
  return { session: response.session(), user, customer }
}

function dataOf(response: any) {
  return response.body().data
}

test.group('Orders | by order number', (group) => {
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

  test("the project's grant opens its order by number", async ({ client, assert }) => {
    const { project, order, grant } = await placedOrder()

    const response = await client
      .get(`/v1/orders/${order.orderNumber}`)
      .header('x-project-grant', grant)

    response.assertStatus(200)
    assert.equal(dataOf(response).uuid, order.uuid)
    assert.equal(dataOf(response).orderNumber, order.orderNumber)
    assert.equal(dataOf(response).projectUuid, project.uuid)
  })

  test('the number is matched whatever its case', async ({ client }) => {
    const { order, grant } = await placedOrder()

    const response = await client
      .get(`/v1/orders/${order.orderNumber.toLowerCase()}`)
      .header('x-project-grant', grant)

    response.assertStatus(200)
  })

  test("another project's grant, or none, gets a 404", async ({ client }) => {
    const { order } = await placedOrder()
    const { grant: otherGrant } = await placedOrder()

    const withOther = await client
      .get(`/v1/orders/${order.orderNumber}`)
      .header('x-project-grant', otherGrant)
    withOther.assertStatus(404)

    const withNone = await client.get(`/v1/orders/${order.orderNumber}`)
    withNone.assertStatus(404)
  })

  test('an unknown number gets the same 404', async ({ client, assert }) => {
    const { grant } = await placedOrder()

    const response = await client.get('/v1/orders/ORD-NOSUCHORDR').header('x-project-grant', grant)

    response.assertStatus(404)
    assert.equal(response.body().error, 'Order not found')
  })

  test('the signed-in owner opens it without a grant', async ({ client }) => {
    const { session, customer } = await signup(client)
    const { order } = await placedOrder(customer.id)

    const response = await client.get(`/v1/orders/${order.orderNumber}`).withSession(session)

    response.assertStatus(200)
  })

  test('staff can open any order', async ({ client }) => {
    const { session, user } = await signup(client)
    await makeAdmin(user)
    const { order } = await placedOrder()

    const response = await client
      .get(`/v1/orders/${order.orderNumber}`)
      .withSession(withAdminAuth(session, user))

    response.assertStatus(200)
  })

  test('the project order route includes the project uuid', async ({ client, assert }) => {
    const { project, grant } = await placedOrder()

    const response = await client
      .get(`/v1/projects/${project.uuid}/order`)
      .header('x-project-grant', grant)

    response.assertStatus(200)
    assert.equal(dataOf(response)[0].projectUuid, project.uuid)
  })

  test('order numbers are unique', async ({ assert }) => {
    const { order } = await placedOrder()
    const { project } = await placedOrder()

    await assert.rejects(() =>
      Order.create({
        uuid: string.uuid(),
        projectId: project.id,
        orderNumber: order.orderNumber,
        subtotal: '1.00',
        tax: '0.00',
        total: '1.00',
        status: 'open',
      })
    )

    const fresh = await generateOrderNumber()
    assert.match(fresh, /^ORD-[A-Z0-9_-]{10}$/)
    assert.notEqual(fresh, order.orderNumber)
  })
  test('the project order route says which quote each order paid for', async ({
    client,
    assert,
  }) => {
    const { project, order, grant } = await placedOrder()
    const quote = await Quote.create({
      uuid: string.uuid(),
      projectId: project.id,
      revision: 1,
      status: 'accepted',
      generatedBy: 'system',
      subtotal: '100.00',
      tax: '8.00',
      total: '108.00',
    })
    order.quoteId = quote.id
    await order.save()

    const response = await client
      .get(`/v1/projects/${project.uuid}/order`)
      .header('x-project-grant', grant)

    response.assertStatus(200)
    assert.equal(dataOf(response)[0].quoteUuid, quote.uuid)
  })
})

import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Customer from '#models/customer'
import OrderStatusHistory from '#models/order_status_history'
import Vendor from '#models/vendor'
import { openInstantOrder } from '#tests/helpers/identity'
import { activeVendorAttributes, expectStatus, signupAs } from '#tests/helpers/vendors'
import string from '@adonisjs/core/helpers/string'

async function customerWithOrder(client: any) {
  const signed = await signupAs(client, 'customer')
  const customer = await Customer.findByOrFail('userId', signed.user.id)
  const opened = await openInstantOrder(customer)
  return { ...signed, customer, ...opened }
}

function bodyOf(response: { body(): unknown }): any {
  return response.body()
}

test.group('Admin | orders and users', (group) => {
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

  test('non-admins get 403', async ({ client }) => {
    const { session, order, user } = await customerWithOrder(client)
    for (const path of [
      '/v1/admin/orders',
      `/v1/admin/orders/${order.uuid}`,
      '/v1/admin/users',
      `/v1/admin/users/${user.uuid}`,
    ]) {
      await expectStatus(client.get(path).withSession(session), 403)
    }
  })

  test('orders: newest first, paginated, filtered and searched', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const first = await customerWithOrder(client)
    const second = await customerWithOrder(client)
    second.order.status = 'shipped'
    await second.order.save()

    const all = await expectStatus(
      client.get('/v1/admin/orders').qs({ perPage: 1 }).withSession(admin.session),
      200
    )
    assert.lengthOf(bodyOf(all).data, 1)
    assert.equal(bodyOf(all).data[0].uuid, second.order.uuid)
    assert.equal(bodyOf(all).metadata.total, 2)
    assert.equal(bodyOf(all).metadata.lastPage, 2)
    assert.equal(bodyOf(all).data[0].customer.email, second.user.email)

    const byStatus = await expectStatus(
      client.get('/v1/admin/orders').qs({ status: 'open' }).withSession(admin.session),
      200
    )
    assert.deepEqual(
      bodyOf(byStatus).data.map((o: any) => o.uuid),
      [first.order.uuid]
    )

    for (const q of [
      first.order.orderNumber.toLowerCase(),
      first.order.uuid.slice(0, 8).toUpperCase(),
      first.user.email.toUpperCase(),
    ]) {
      const found = await expectStatus(
        client.get('/v1/admin/orders').qs({ q }).withSession(admin.session),
        200
      )
      assert.deepEqual(
        bodyOf(found).data.map((o: any) => o.uuid),
        [first.order.uuid],
        `searching ${q}`
      )
    }

    // A wildcard is matched literally, not as "anything".
    const wildcard = await expectStatus(
      client.get('/v1/admin/orders').qs({ q: '%' }).withSession(admin.session),
      200
    )
    assert.lengthOf(bodyOf(wildcard).data, 0)

    await expectStatus(
      client
        .get('/v1/admin/orders')
        .qs({ status: 'nope' } as any)
        .withSession(admin.session),
      422
    )
  })

  test('orders: search by vendor name', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const { order } = await customerWithOrder(client)
    const vendor = await Vendor.create({
      ...activeVendorAttributes(),
      uuid: string.uuid(),
      displayName: 'Finch Works',
    } as any)
    order.vendorId = vendor.id
    await order.save()

    const found = await expectStatus(
      client.get('/v1/admin/orders').qs({ q: 'finch' }).withSession(admin.session),
      200
    )
    assert.equal(bodyOf(found).data[0].vendor.displayName, 'Finch Works')
  })

  test('order detail: lines, payment, history; unknown is 404', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const { order, quote } = await customerWithOrder(client)
    await OrderStatusHistory.create({
      orderId: order.id,
      oldStatus: 'paid',
      newStatus: 'open',
      changedById: admin.user.id,
    })

    const response = await expectStatus(
      client.get(`/v1/admin/orders/${order.uuid}`).withSession(admin.session),
      200
    )
    const data = bodyOf(response).data
    assert.equal(data.orderNumber, order.orderNumber)
    assert.equal(data.quoteUuid, quote.uuid)
    assert.lengthOf(data.items, 1)
    assert.equal(data.items[0].technology, 'fdm')
    assert.equal(data.payment.status, 'authorized')
    assert.equal(data.payment.refundable, '0.00', 'nothing to refund until captured')
    assert.deepEqual(data.refunds, [])
    assert.equal(data.statusHistory[0].newStatus, 'open')
    assert.equal(data.statusHistory[0].changedBy.email, admin.user.email)
    assert.isNull(data.payout)
    assert.notProperty(data, 'address')

    await expectStatus(
      client.get(`/v1/admin/orders/${string.uuid()}`).withSession(admin.session),
      404
    )
  })

  test('users: search by email or name; detail lists their orders', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const { user, order } = await customerWithOrder(client)
    user.fullName = 'Ada Lovelace'
    await user.save()

    const byName = await expectStatus(
      client.get('/v1/admin/users').qs({ q: 'lovelace' }).withSession(admin.session),
      200
    )
    assert.deepEqual(
      bodyOf(byName).data.map((u: any) => u.uuid),
      [user.uuid]
    )
    assert.isNotNull(bodyOf(byName).data[0].customerUuid)

    const byEmail = await expectStatus(
      client.get('/v1/admin/users').qs({ q: user.email.toUpperCase() }).withSession(admin.session),
      200
    )
    assert.lengthOf(bodyOf(byEmail).data, 1)

    const all = await expectStatus(client.get('/v1/admin/users').withSession(admin.session), 200)
    assert.equal(bodyOf(all).metadata.total, 2, 'the admin and the customer')

    const detail = await expectStatus(
      client.get(`/v1/admin/users/${user.uuid}`).withSession(admin.session),
      200
    )
    assert.equal(bodyOf(detail).data.user.email, user.email)
    assert.deepEqual(
      bodyOf(detail).data.orders.map((o: any) => o.uuid),
      [order.uuid]
    )

    await expectStatus(
      client.get(`/v1/admin/users/${string.uuid()}`).withSession(admin.session),
      404
    )
  })
})

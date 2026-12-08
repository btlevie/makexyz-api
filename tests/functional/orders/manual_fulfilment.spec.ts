import { createHmac } from 'node:crypto'
import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { DateTime } from 'luxon'
import env from '#start/env'
import AuditEvent from '#models/audit_event'
import Message from '#models/message'
import ModerationCase from '#models/moderation_case'
import Order from '#models/order'
import Payment from '#models/payment'
import Project from '#models/project'
import Shipment from '#models/shipment'
import VendorPayout from '#models/vendor_payout'
import { flagUnconfirmedDeliveries } from '#services/manual_order_service'
import { clearRuleConfigCache } from '#services/moderation/rule_registry'
import { fakePaymentGateway } from '#services/payment_gateway_service'
import { fakeShippingLabelGateway } from '#services/shipping_label_gateway_service'
import { fakeTaxCalculator } from '#services/tax_calculator_service'
import { dataOf, paidManualOrder } from '#tests/helpers/manual_quotes'
import { expectStatus, signupAs } from '#tests/helpers/vendors'

const webhookSecret = env.get('EASYPOST_WEBHOOK_SECRET')!

function sign(payload: string) {
  return `hmac-sha256-hex=${createHmac('sha256', webhookSecret).update(payload, 'utf8').digest('hex')}`
}

/** A tracker.updated event for a standalone tracker - no EasyPost shipment id. */
function trackerEvent(trackerId: string, trackingCode: string, status: string) {
  return JSON.stringify({
    id: `evt_${string.generateRandom(12)}`,
    object: 'Event',
    description: 'tracker.updated',
    result: {
      id: trackerId,
      object: 'Tracker',
      status,
      tracking_code: trackingCode,
      shipment_id: null,
      updated_at: DateTime.now().toISO(),
    },
  })
}

async function postTrackerEvent(client: any, payload: string) {
  const response = await client
    .post('/v1/webhooks/easypost')
    .header('x-hmac-signature', sign(payload))
    .header('content-type', 'application/json')
    .json(JSON.parse(payload))
  response.assertStatus(200)
}

/** Moves a paid manual order through production to ready_to_ship. */
async function readyToShip(client: any, session: any, orderUuid: string) {
  await expectStatus(
    client.patch(`/v1/vendor/orders/${orderUuid}/start-production`).withSession(session),
    200
  )
  await expectStatus(
    client.patch(`/v1/vendor/orders/${orderUuid}/ready-to-ship`).withSession(session),
    200
  )
}

function addTracking(client: any, session: any, orderUuid: string, body: object) {
  return client.post(`/v1/vendor/orders/${orderUuid}/tracking`).withSession(session).json(body)
}

const TRACKING = { carrier: 'USPS', trackingNumber: '9400 1000 0000 0000 0000 00' }

test.group('Manual orders | fulfilment and refunds', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    clearRuleConfigCache()
    fakePaymentGateway.reset()
    fakeTaxCalculator.reset()
    fakeShippingLabelGateway.reset()
    return async () => {
      drive.restore('s3')
      clearRuleConfigCache()
      fakePaymentGateway.reset()
      fakeTaxCalculator.reset()
      fakeShippingLabelGateway.reset()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('vendor tracking ships the order, and the tracker webhook delivers it and starts the payout clock', async ({
    client,
    assert,
  }) => {
    const { vendor, conversation, orderUuid } = await paidManualOrder(client)
    await readyToShip(client, vendor.session, orderUuid)

    const response = await addTracking(client, vendor.session, orderUuid, {
      ...TRACKING,
      weightOz: '12.5',
    })
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'shipped')

    const order = await Order.findByOrFail('uuid', orderUuid)
    const shipment = await Shipment.findByOrFail('orderId', order.id)
    assert.equal(shipment.source, 'vendor_tracking')
    assert.equal(shipment.status, 'shipped')
    assert.equal(shipment.trackingNumber, '9400100000000000000000')
    assert.equal(shipment.carrier, 'USPS')
    assert.isNull(shipment.lengthIn)
    assert.match(shipment.easypostTrackerId!, /^trk_fake_/)
    assert.isNull(shipment.easypostShipmentId)
    assert.equal(fakeShippingLabelGateway.purchaseCount, 0)
    assert.isNotNull(
      await Message.query()
        .where('conversationId', conversation.id)
        .where('body', 'like', '%shipped%')
        .first()
    )

    await postTrackerEvent(
      client,
      trackerEvent(shipment.easypostTrackerId!, shipment.trackingNumber!, 'delivered')
    )
    await order.refresh()
    await shipment.refresh()
    assert.equal(order.status, 'delivered')
    assert.equal(shipment.status, 'delivered')
    const payout = await VendorPayout.findByOrFail('orderId', order.id)
    assert.isNotNull(payout.eligibleAt)
  })

  test('tracking needs the order ready to ship, and is for manual orders only', async ({
    client,
  }) => {
    const { vendor, orderUuid } = await paidManualOrder(client)
    await expectStatus(addTracking(client, vendor.session, orderUuid, TRACKING), 422)

    const other = await signupAs(client, 'customer')
    await expectStatus(addTracking(client, other.session, orderUuid, TRACKING), 403)
  })

  test('a tracking provider failure changes nothing', async ({ client, assert }) => {
    const { vendor, orderUuid } = await paidManualOrder(client)
    await readyToShip(client, vendor.session, orderUuid)
    fakeShippingLabelGateway.failNextTracker = true

    await expectStatus(addTracking(client, vendor.session, orderUuid, TRACKING), 502)
    const order = await Order.findByOrFail('uuid', orderUuid)
    assert.equal(order.status, 'ready_to_ship')
    assert.lengthOf(await Shipment.all(), 0)
  })

  test('tracking the carrier never confirms opens one case after 21 days; an admin confirms delivery', async ({
    client,
    assert,
  }) => {
    const { vendor, orderUuid } = await paidManualOrder(client)
    const { session: adminSession } = await signupAs(client, 'admin')
    await readyToShip(client, vendor.session, orderUuid)
    await expectStatus(addTracking(client, vendor.session, orderUuid, TRACKING), 200)
    const order = await Order.findByOrFail('uuid', orderUuid)

    assert.equal(await flagUnconfirmedDeliveries(), 0)
    await Order.query()
      .where('id', order.id)
      .update({ shipped_at: DateTime.now().minus({ days: 22 }).toSQL() })
    assert.equal(await flagUnconfirmedDeliveries(), 1)
    assert.equal(await flagUnconfirmedDeliveries(), 0)

    const moderationCase = await ModerationCase.query()
      .where('source', 'unconfirmed_delivery')
      .firstOrFail()
    assert.equal(moderationCase.vendorId, vendor.vendor.id)
    assert.equal((moderationCase.details as any).orderUuid, orderUuid)
    // The payout waits: no delivery, no eligibility.
    const payout = await VendorPayout.findByOrFail('orderId', order.id)
    assert.isNull(payout.eligibleAt)

    const delivered = await client
      .post(`/v1/admin/orders/${orderUuid}/mark-delivered`)
      .withSession(adminSession)
      .json({ note: 'Customer confirmed receipt by phone' })
    delivered.assertStatus(200)
    assert.equal(dataOf(delivered).status, 'delivered')
    await payout.refresh()
    assert.isNotNull(payout.eligibleAt)
    await moderationCase.refresh()
    assert.equal(moderationCase.status, 'resolved')

    await expectStatus(
      client
        .post(`/v1/admin/orders/${orderUuid}/mark-delivered`)
        .withSession(vendor.session)
        .json({}),
      403
    )
  })

  test('a vendor cancels before shipping: full refund, order and payout cancelled, thread told', async ({
    client,
    assert,
  }) => {
    const { vendor, project, conversation, orderUuid } = await paidManualOrder(client)

    const response = await client
      .post(`/v1/vendor/orders/${orderUuid}/cancel`)
      .withSession(vendor.session)
      .json({ reason: 'Our printer is down for two weeks' })
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'cancelled')

    assert.lengthOf(fakePaymentGateway.refunds, 1)
    // 80.00 of lines + 6.40 tax, all of it.
    assert.equal(fakePaymentGateway.refunds[0].amount, '86.40')
    const order = await Order.findByOrFail('uuid', orderUuid)
    const payout = await VendorPayout.findByOrFail('orderId', order.id)
    assert.equal(payout.status, 'cancelled')
    const refreshed = await Project.findOrFail(project.id)
    assert.equal(refreshed.status, 'cancelled')
    assert.isNotNull(
      await Message.query()
        .where('conversationId', conversation.id)
        .where('body', 'like', '%cancelled order%printer is down%')
        .first()
    )

    // Once shipped (or cancelled), it can't be cancelled again.
    await expectStatus(
      client
        .post(`/v1/vendor/orders/${orderUuid}/cancel`)
        .withSession(vendor.session)
        .json({ reason: 'again' }),
      409
    )
  })

  test('cancelling an order whose capture never happened releases the hold instead', async ({
    client,
    assert,
  }) => {
    fakePaymentGateway.failNextCapture()
    const { vendor, orderUuid } = await paidManualOrder(client)
    const payment = await Payment.firstOrFail()
    assert.equal(payment.status, 'authorized')

    await expectStatus(
      client
        .post(`/v1/vendor/orders/${orderUuid}/cancel`)
        .withSession(vendor.session)
        .json({ reason: 'Material out of stock' }),
      200
    )
    await payment.refresh()
    assert.equal(payment.status, 'cancelled')
    assert.lengthOf(fakePaymentGateway.refunds, 0)
  })

  test('frequent vendor cancellations open one behavioral case', async ({ client, assert }) => {
    const { vendor, orderUuid } = await paidManualOrder(client)
    const order = await Order.findByOrFail('uuid', orderUuid)
    // Two earlier cancellations by the same vendor within the window.
    for (let i = 0; i < 2; i++) {
      const earlier = await Order.create({
        uuid: string.uuid(),
        quoteId: null,
        projectId: order.projectId,
        customerId: order.customerId,
        vendorId: vendor.vendor.id,
        orderNumber: `ORD-${string.generateRandom(10).toUpperCase()}`,
        subtotal: '10.00',
        tax: '0.00',
        total: '10.00',
        status: 'cancelled',
      })
      await AuditEvent.create({
        entityType: 'order',
        entityId: earlier.id,
        eventType: 'updated',
        userId: vendor.user.id,
        payload: { reason: 'cancelled_by_vendor' },
      })
    }
    assert.lengthOf(await ModerationCase.query().where('source', 'behavioral'), 0)

    await expectStatus(
      client
        .post(`/v1/vendor/orders/${orderUuid}/cancel`)
        .withSession(vendor.session)
        .json({ reason: 'Third cancellation this quarter' }),
      200
    )
    const cases = await ModerationCase.query().where('source', 'behavioral')
    assert.lengthOf(cases, 1)
    assert.equal(cases[0].vendorId, vendor.vendor.id)
    assert.equal((cases[0].details as any).pattern, 'frequent_order_cancellations')
  })

  test('an admin refunds part of an order, and never more than is left', async ({
    client,
    assert,
  }) => {
    const { vendor, orderUuid } = await paidManualOrder(client)
    const { session: adminSession } = await signupAs(client, 'admin')

    const partial = await client
      .post(`/v1/admin/orders/${orderUuid}/refund`)
      .withSession(adminSession)
      .json({ amount: '20.00', reason: 'One bracket arrived cracked' })
    partial.assertStatus(200)
    assert.equal(dataOf(partial).amount, '20.00')
    assert.equal(fakePaymentGateway.refunds[0].amount, '20.00')

    const tooMuch = await client
      .post(`/v1/admin/orders/${orderUuid}/refund`)
      .withSession(adminSession)
      .json({ amount: '70.00', reason: 'Over the remaining 66.40' })
    tooMuch.assertStatus(422)

    const rest = await client
      .post(`/v1/admin/orders/${orderUuid}/refund`)
      .withSession(adminSession)
      .json({ reason: 'Refund the remainder' })
    rest.assertStatus(200)
    assert.equal(dataOf(rest).amount, '66.40')

    const nothingLeft = await client
      .post(`/v1/admin/orders/${orderUuid}/refund`)
      .withSession(adminSession)
      .json({ reason: 'Again' })
    nothingLeft.assertStatus(422)

    await expectStatus(
      client
        .post(`/v1/admin/orders/${orderUuid}/refund`)
        .withSession(vendor.session)
        .json({ reason: 'not allowed' }),
      403
    )
  })
})

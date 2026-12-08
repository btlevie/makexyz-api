import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { DateTime } from 'luxon'
import CheckoutSession from '#models/checkout_session'
import Conversation from '#models/conversation'
import Message from '#models/message'
import Order from '#models/order'
import OrderItem from '#models/order_item'
import OrderStatusHistory from '#models/order_status_history'
import Payment from '#models/payment'
import type Project from '#models/project'
import Quote from '#models/quote'
import VendorPayout from '#models/vendor_payout'
import {
  authorizeCheckoutSession,
  captureManualOrders,
  PaymentAuthorizationFailedError,
} from '#services/checkout_service'
import { closeExpiredConversations } from '#services/conversation_service'
import { clearRuleConfigCache } from '#services/moderation/rule_registry'
import { fakePaymentGateway } from '#services/payment_gateway_service'
import { computePayoutBreakdown } from '#services/payout_calculation_service'
import { fakeTaxCalculator } from '#services/tax_calculator_service'
import { dataOf, manualProject, sentQuote } from '#tests/helpers/manual_quotes'
import { expectStatus } from '#tests/helpers/vendors'

const ADDRESS = {
  shippingRecipientName: 'Sam Customer',
  shippingLine1: '500 Valencia St',
  shippingCity: 'San Francisco',
  shippingState: 'CA',
  shippingPostalCode: '94110',
}

const CARD = { provider: 'stripe', providerToken: 'pm_card_visa' }

/** A vendor-sent quote, configured by its customer and ready to pay. */
async function payableQuote(client: any) {
  const parties = await manualProject(client)
  const sent = await sentQuote(client, parties.vendor.session, parties.project)
  const configured = await client
    .patch(`/v1/projects/${parties.project.uuid}/quotes/${sent.uuid}/configure`)
    .withSession(parties.customer.session)
    .json(ADDRESS)
  configured.assertStatus(200)
  return { ...parties, quoteUuid: sent.uuid as string }
}

function pay(client: any, session: any, project: Project, quoteUuid: string) {
  return client
    .post(`/v1/projects/${project.uuid}/quotes/${quoteUuid}/pay`)
    .withSession(session)
    .json(CARD)
}

test.group('Manual quotes | checkout', (group) => {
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
    return async () => {
      drive.restore('s3')
      clearRuleConfigCache()
      fakePaymentGateway.reset()
      fakeTaxCalculator.reset()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('paying accepts the order for the vendor, captures it and creates the payout', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project, conversation, quoteUuid } = await payableQuote(client)

    const response = await pay(client, customer.session, project, quoteUuid)
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'accepted')
    // 80.00 of lines + 8% fake tax.
    assert.equal(Number(dataOf(response).total), 86.4)

    const order = await Order.findByOrFail('uuid', dataOf(response).uuid)
    assert.equal(order.vendorId, vendor.vendor.id)
    assert.isNull(order.routingStage)
    assert.isNull(order.productionTimeFeeAmount)

    const quote = await Quote.findByOrFail('uuid', quoteUuid)
    assert.equal(quote.status, 'accepted')
    await project.refresh()
    assert.equal(project.status, 'ordered')

    const session = await CheckoutSession.findByOrFail('quoteId', quote.id)
    assert.equal(session.status, 'completed')
    const payment = await Payment.findByOrFail('checkoutSessionId', session.id)
    assert.equal(payment.status, 'captured')
    assert.isTrue(fakeTaxCalculator.isFinalized(quote.stripeTaxCalculationId!))

    const items = await OrderItem.query().where('orderId', order.id).orderBy('id', 'asc')
    assert.deepEqual(
      items.map((item) => item.lineKind),
      ['part', 'service', 'shipping']
    )
    const history = await OrderStatusHistory.findByOrFail('orderId', order.id)
    assert.equal(history.newStatus, 'accepted')

    // 25.00 x 0.85 + 40.00 x 0.85 + 15.00 shipping in full.
    const payout = await VendorPayout.findByOrFail('orderId', order.id)
    assert.equal(Number(payout.amount), 70.25)
    assert.equal(payout.status, 'pending')
    assert.equal(payout.breakdown.commissionRate, '15.00')
    assert.deepEqual(
      payout.breakdown.lines.map((line) => [line.lineKind, line.percentage, line.amount]),
      [
        ['part', '85.00', '21.25'],
        ['service', '85.00', '34.00'],
        ['shipping', '100.00', '15.00'],
      ]
    )
    // The generic entry point dispatches to the manual breakdown.
    const recomputed = await computePayoutBreakdown(order, vendor.vendor)
    assert.equal(recomputed.total, '70.25')

    // The inquiry thread now carries the order, with a note.
    await conversation.refresh()
    assert.equal(conversation.orderId, order.id)
    const note = await Message.query()
      .where('conversationId', conversation.id)
      .where('body', 'like', '%paid%')
      .firstOrFail()
    assert.equal(note.refUuid, quoteUuid)
  })

  test('paying again returns the same order and never charges twice', async ({
    client,
    assert,
  }) => {
    const { customer, project, quoteUuid } = await payableQuote(client)
    const first = await pay(client, customer.session, project, quoteUuid)
    const second = await pay(client, customer.session, project, quoteUuid)
    second.assertStatus(200)
    assert.equal(dataOf(second).uuid, dataOf(first).uuid)
    assert.lengthOf(await Payment.all(), 1)
  })

  test('a quote that is not payable is refused before any card is touched', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project, quoteUuid } = await payableQuote(client)

    // Only its customer pays.
    await expectStatus(pay(client, vendor.session, project, quoteUuid), 403)

    // Expired.
    await Quote.query()
      .where('uuid', quoteUuid)
      .update({ expires_at: DateTime.now().minus({ minutes: 1 }).toSQL() })
    await expectStatus(pay(client, customer.session, project, quoteUuid), 409)
    await Quote.query()
      .where('uuid', quoteUuid)
      .update({ expires_at: DateTime.now().plus({ days: 5 }).toSQL() })

    // The vendor can no longer take orders.
    vendor.vendor.status = 'suspended'
    await vendor.vendor.save()
    const unavailable = await pay(client, customer.session, project, quoteUuid)
    unavailable.assertStatus(409)
    assert.include(unavailable.body().error, 'nothing was charged')

    assert.lengthOf(await Payment.all(), 0)
    assert.lengthOf(await Order.all(), 0)
  })

  test('an unconfigured quote must get an address first', async ({ client }) => {
    const { customer, vendor, project } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)
    await expectStatus(pay(client, customer.session, project, sent.uuid), 422)
  })

  test('a quote superseded mid-checkout releases the hold and charges nothing', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project, quoteUuid } = await payableQuote(client)
    fakePaymentGateway.requireActionOnNextAuthorize()
    const pending = await pay(client, customer.session, project, quoteUuid)
    pending.assertStatus(202)

    // The vendor sends a new revision while the customer is in 3D Secure.
    const stale = await Quote.findByOrFail('uuid', quoteUuid)
    await sentQuote(client, vendor.session, project)
    const pendingPayment = await Payment.firstOrFail()
    fakePaymentGateway.completeAction(pendingPayment.transactionId!, 'authorized')

    const session = await CheckoutSession.findByOrFail('quoteId', stale.id)
    await assert.rejects(
      () => authorizeCheckoutSession(session, stale, 'stripe'),
      PaymentAuthorizationFailedError
    )
    await pendingPayment.refresh()
    await session.refresh()
    assert.equal(pendingPayment.status, 'failed')
    assert.equal(session.status, 'failed')
    assert.lengthOf(await Order.all(), 0)
    await stale.refresh()
    assert.equal(stale.status, 'rejected')
  })

  test('a failed capture leaves the order accepted, and the hourly retry captures it', async ({
    client,
    assert,
  }) => {
    const { customer, project, quoteUuid } = await payableQuote(client)
    fakePaymentGateway.failNextCapture()

    const response = await pay(client, customer.session, project, quoteUuid)
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'accepted')
    const payment = await Payment.firstOrFail()
    assert.equal(payment.status, 'authorized')

    assert.deepEqual(await captureManualOrders(), { captured: 1, failed: 0 })
    await payment.refresh()
    assert.equal(payment.status, 'captured')
    assert.deepEqual(await captureManualOrders(), { captured: 0, failed: 0 })
  })

  test('a paid inquiry thread stays open while the order is live', async ({ client, assert }) => {
    const { customer, project, conversation, quoteUuid } = await payableQuote(client)
    await expectStatus(pay(client, customer.session, project, quoteUuid), 200)

    await Conversation.query()
      .where('id', conversation.id)
      .update({ last_message_at: DateTime.now().minus({ days: 120 }).toSQL() })
    await closeExpiredConversations()
    await conversation.refresh()
    assert.equal(conversation.status, 'open')
  })

  test('the instant-quote accept step still does not apply', async ({ client }) => {
    const { customer, project, quoteUuid } = await payableQuote(client)
    await expectStatus(
      client
        .patch(`/v1/projects/${project.uuid}/quotes/${quoteUuid}/accept`)
        .withSession(customer.session),
      409
    )
  })
})

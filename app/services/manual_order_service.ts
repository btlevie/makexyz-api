/**
 * Fulfilling and unwinding manual orders (docs/plans/manual_quotes.md,
 * sections 6 and 7). A manual order's vendor ships with their own carrier:
 *
 * - **Tracking** (addVendorTracking): the vendor enters the carrier and
 *   tracking number once the order is `ready_to_ship`. That creates a
 *   `vendor_tracking` shipment (already `shipped`) and a standalone EasyPost
 *   Tracker, and moves the order to `shipped`. The tracker's webhooks then
 *   deliver it through the same path as a bought label
 *   (shipment_tracking_service.ts) - which is what starts the payout clock.
 * - **Never confirmed** (flagUnconfirmedDeliveries): tracking the carrier
 *   never reports delivered (a bogus number, an untrackable carrier) leaves
 *   the order `shipped` and the payout ineligible; after
 *   `unconfirmedDeliveryDays` an admin gets an `unconfirmed_delivery` case
 *   and either confirms delivery (markDeliveredByAdmin) or refunds. Payout
 *   therefore needs carrier-confirmed delivery or an admin's decision.
 * - **Vendor cancellation** (cancelManualOrder), before shipping: the full
 *   payment is refunded (or the hold released), then the order and its
 *   payout are cancelled and the thread is told. Frequent cancellations open
 *   a behavioral case.
 */
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import manualQuotesConfig from '#config/manual_quotes'
import AuditEvent from '#models/audit_event'
import Conversation from '#models/conversation'
import ModerationCase from '#models/moderation_case'
import Order from '#models/order'
import OrderStatusHistory from '#models/order_status_history'
import Project from '#models/project'
import Shipment from '#models/shipment'
import type User from '#models/user'
import type Vendor from '#models/vendor'
import VendorPayout from '#models/vendor_payout'
import { postSystemMessage } from '#services/message_service'
import { getPaymentGateway, type PaymentProviderName } from '#services/payment_gateway_service'
import { issueRefund, orderPayment } from '#services/refund_service'
import { getShippingLabelGateway } from '#services/shipping_label_gateway_service'
import { transitionOrder } from '#services/shipment_tracking_service'

export class ManualOrderError extends Error {
  constructor(
    message: string,
    readonly status: 403 | 404 | 409 | 422 | 502 = 409
  ) {
    super(message)
    this.name = 'ManualOrderError'
  }
}

/** Statuses a vendor can still cancel from - before anything has shipped. */
const CANCELLABLE_STATUSES: Order['status'][] = ['accepted', 'in_progress', 'ready_to_ship']

/** The order's project, if it's a manual one (else a 409 - these flows are for manual orders only). */
async function manualProjectOf(order: Order): Promise<Project> {
  const project = order.projectId ? await Project.find(order.projectId) : null
  if (!project || project.source !== 'manual') {
    throw new ManualOrderError(
      'This is an instant-quote order - it ships on a MakeXYZ label (POST …/shipments)'
    )
  }
  return project
}

function assertOwnOrder(order: Order, vendor: Vendor) {
  if (order.vendorId !== vendor.id) {
    throw new ManualOrderError('Order not found', 404)
  }
}

async function noteInThread(project: Project, body: string) {
  if (!project.conversationId) return
  try {
    const conversation = await Conversation.findOrFail(project.conversationId)
    await postSystemMessage(conversation, body)
  } catch (error) {
    logger.error(
      { projectUuid: project.uuid, error: String(error) },
      'Failed to post an order note'
    )
  }
}

/* ------------------------------------------------------------------------ */
/* Tracking                                                                   */
/* ------------------------------------------------------------------------ */

export interface TrackingInput {
  carrier: string
  trackingNumber: string
  weightOz?: string | null
  lengthIn?: string | null
  widthIn?: string | null
  heightIn?: string | null
}

/**
 * The vendor shipped the order with their own carrier. Starts an EasyPost
 * Tracker first (a provider failure changes nothing and can be retried),
 * then records the shipment and moves the order `ready_to_ship -> shipped`.
 */
export async function addVendorTracking(
  order: Order,
  vendor: Vendor,
  input: TrackingInput,
  actorUserId: number
): Promise<Shipment> {
  assertOwnOrder(order, vendor)
  const project = await manualProjectOf(order)
  if (order.status !== 'ready_to_ship') {
    throw new ManualOrderError(
      `Mark the order ready to ship first (it's ${order.status}).`,
      order.status === 'shipped' ? 409 : 422
    )
  }

  const trackingNumber = input.trackingNumber.replace(/\s+/g, '').toUpperCase()
  let tracker
  try {
    tracker = await getShippingLabelGateway().createTracker(trackingNumber, input.carrier)
  } catch (error) {
    logger.warn(
      { orderUuid: order.uuid, error: String(error) },
      'Could not start tracking a vendor shipment'
    )
    throw new ManualOrderError("We couldn't start tracking that number - try again shortly.", 502)
  }

  const now = DateTime.now()
  const shipment = await db.transaction(async (trx) => {
    const created = await Shipment.create(
      {
        uuid: string.uuid(),
        orderId: order.id,
        vendorId: vendor.id,
        addressId: order.addressId,
        source: 'vendor_tracking',
        carrier: input.carrier,
        serviceLevel: null,
        trackingNumber,
        trackingUrl: tracker.publicUrl,
        trackerStatus: tracker.status,
        easypostTrackerId: tracker.trackerId,
        weightOz: input.weightOz ?? null,
        lengthIn: input.lengthIn ?? null,
        widthIn: input.widthIn ?? null,
        heightIn: input.heightIn ?? null,
        status: 'shipped',
        shippedAt: now,
      },
      { client: trx }
    )
    const moved = await transitionOrder(order.id, 'ready_to_ship', 'shipped', now, trx, actorUserId)
    if (!moved) {
      throw new ManualOrderError('The order changed meanwhile - reload it and try again.')
    }
    return created
  })

  await order.refresh()
  await noteInThread(
    project,
    `The manufacturer shipped order ${order.orderNumber} with ${input.carrier} (tracking ${trackingNumber}).`
  )
  return shipment
}

/* ------------------------------------------------------------------------ */
/* Delivery that's never confirmed                                            */
/* ------------------------------------------------------------------------ */

/**
 * Daily: manual orders shipped on vendor-entered tracking that the carrier
 * hasn't reported delivered after `unconfirmedDeliveryDays` get one open
 * `unconfirmed_delivery` case each (deduplicated per order).
 */
export async function flagUnconfirmedDeliveries(now = DateTime.now()): Promise<number> {
  const cutoff = now.minus({ days: manualQuotesConfig.fulfilment.unconfirmedDeliveryDays })
  const orders = await Order.query()
    .where('status', 'shipped')
    .where('shippedAt', '<', cutoff.toSQL()!)
    .whereExists((query) =>
      query
        .from('shipments')
        .whereRaw('shipments.order_id = orders.id')
        .where('shipments.source', 'vendor_tracking')
    )

  let opened = 0
  for (const order of orders) {
    const dedupKey = `unconfirmed-delivery:${order.uuid}`
    const open = await ModerationCase.query()
      .where('dedupKey', dedupKey)
      .whereNot('status', 'resolved')
      .first()
    if (open) continue
    const shipments = await Shipment.query()
      .where('orderId', order.id)
      .where('source', 'vendor_tracking')
    await ModerationCase.create({
      uuid: string.uuid(),
      messageId: null,
      customerId: order.customerId,
      vendorId: order.vendorId,
      source: 'unconfirmed_delivery',
      priority: 50,
      status: 'open',
      missedByAutomation: false,
      dedupKey,
      details: {
        orderUuid: order.uuid,
        orderNumber: order.orderNumber,
        shippedAt: order.shippedAt?.toISO() ?? null,
        shipments: shipments.map((shipment) => ({
          carrier: shipment.carrier,
          trackingNumber: shipment.trackingNumber,
          trackerStatus: shipment.trackerStatus,
        })),
      },
    })
    opened++
  }
  return opened
}

/**
 * An admin confirms a shipped order was delivered (the carrier never did):
 * its live shipments become delivered and the order `shipped -> delivered`,
 * which starts the vendor payout's hold period, exactly as a carrier event
 * would.
 */
export async function markDeliveredByAdmin(order: Order, admin: User, note?: string | null) {
  if (order.status !== 'shipped') {
    throw new ManualOrderError(
      `Only a shipped order can be marked delivered (it's ${order.status}).`
    )
  }
  const now = DateTime.now()
  await db.transaction(async (trx) => {
    await Shipment.query({ client: trx })
      .where('orderId', order.id)
      .whereNotIn('status', ['delivered', 'cancelled'])
      .update({ status: 'delivered', delivered_at: now.toSQL(), updated_at: now.toSQL() })
    const moved = await transitionOrder(order.id, 'shipped', 'delivered', now, trx, admin.id)
    if (!moved) {
      throw new ManualOrderError('The order changed meanwhile - reload it and try again.')
    }
    await AuditEvent.create(
      {
        entityType: 'order',
        entityId: order.id,
        eventType: 'updated',
        userId: admin.id,
        payload: {
          reason: 'delivery_confirmed_by_admin',
          orderUuid: order.uuid,
          note: note ?? null,
        },
      },
      { client: trx }
    )
    await ModerationCase.query({ client: trx })
      .where('dedupKey', `unconfirmed-delivery:${order.uuid}`)
      .whereNot('status', 'resolved')
      .update({
        status: 'resolved',
        resolution: 'approved',
        resolved_by_id: admin.id,
        resolved_at: now.toSQL(),
        updated_at: now.toSQL(),
      })
  })
  await order.refresh()
  return order
}

/* ------------------------------------------------------------------------ */
/* Vendor cancellation                                                        */
/* ------------------------------------------------------------------------ */

/**
 * The vendor cancels a manual order before shipping it. The money goes back
 * first - a full refund of a captured payment, or the hold released if
 * capture never happened - so a provider failure leaves the order as it was
 * (502, retry). Then, in one transaction: the order becomes `cancelled`
 * (conditional, plus a history row), its pending/held payout is cancelled,
 * and the project is `cancelled`. The thread is told why.
 */
export async function cancelManualOrder(
  order: Order,
  vendor: Vendor,
  reason: string,
  actorUserId: number
): Promise<Order> {
  assertOwnOrder(order, vendor)
  const project = await manualProjectOf(order)
  if (!CANCELLABLE_STATUSES.includes(order.status)) {
    throw new ManualOrderError(
      `A ${order.status} order can't be cancelled - contact MakeXYZ support for a refund.`
    )
  }

  const payment = await orderPayment(order)
  try {
    if (payment?.status === 'authorized') {
      await getPaymentGateway(payment.provider as PaymentProviderName).cancel(
        payment.transactionId!
      )
      payment.merge({ status: 'cancelled', cancelledAt: DateTime.now() })
      await payment.save()
    } else if (payment?.status === 'captured') {
      await issueRefund(order, { reason: `Cancelled by the manufacturer: ${reason}`, actorUserId })
    }
  } catch (error) {
    logger.error(
      { orderUuid: order.uuid, error: String(error) },
      'Refund failed for a vendor-cancelled manual order'
    )
    throw new ManualOrderError(
      "The refund couldn't be issued, so the order wasn't cancelled - try again shortly.",
      502
    )
  }

  const now = DateTime.now()
  const previousStatus = order.status
  await db.transaction(async (trx) => {
    const updated = await Order.query({ client: trx })
      .where('id', order.id)
      .whereIn('status', CANCELLABLE_STATUSES)
      .update({ status: 'cancelled', updated_at: now.toSQL() })
      .then((result) => Number(result) || 0)
    if (updated > 0) {
      await OrderStatusHistory.create(
        {
          orderId: order.id,
          oldStatus: previousStatus,
          newStatus: 'cancelled',
          changedById: actorUserId,
        },
        { client: trx }
      )
    }
    // Cancelled even if a full-refund webhook already moved the order to 'refunded'.
    await VendorPayout.query({ client: trx })
      .where('orderId', order.id)
      .whereIn('status', ['pending', 'held'])
      .update({ status: 'cancelled', cancelled_at: now.toSQL(), updated_at: now.toSQL() })
    await Project.query({ client: trx })
      .where('id', project.id)
      .update({ status: 'cancelled', cancelled_at: now.toSQL(), updated_at: now.toSQL() })
    await AuditEvent.create(
      {
        entityType: 'order',
        entityId: order.id,
        eventType: 'updated',
        userId: actorUserId,
        payload: { reason: 'cancelled_by_vendor', orderUuid: order.uuid, cancelReason: reason },
      },
      { client: trx }
    )
  })

  await order.refresh()
  await noteInThread(
    project,
    `The manufacturer cancelled order ${order.orderNumber}: ${reason}. ${
      payment?.status === 'captured' || payment?.status === 'refunded'
        ? 'A full refund has been issued.'
        : 'The payment hold has been released - nothing was charged.'
    }`
  )
  await flagFrequentCancellations(vendor)
  return order
}

/** Several cancellations in a short window open one behavioral case for staff. */
async function flagFrequentCancellations(vendor: Vendor) {
  const { cancellationCaseThreshold, cancellationWindowDays } = manualQuotesConfig.fulfilment
  const since = DateTime.now().minus({ days: cancellationWindowDays }).toSQL()!
  const recent = await AuditEvent.query()
    .where('entityType', 'order')
    .where('createdAt', '>=', since)
    .whereIn(
      'entityId',
      Order.query().where('vendorId', vendor.id).where('status', 'cancelled').select('id')
    )
  const count = recent.filter((event) => event.payload?.reason === 'cancelled_by_vendor').length
  if (count < cancellationCaseThreshold) return
  const dedupKey = `vendor-cancellations:${vendor.uuid}`
  const open = await ModerationCase.query()
    .where('dedupKey', dedupKey)
    .whereNot('status', 'resolved')
    .first()
  if (open) return
  await ModerationCase.create({
    uuid: string.uuid(),
    messageId: null,
    vendorId: vendor.id,
    customerId: null,
    source: 'behavioral',
    priority: 60,
    status: 'open',
    missedByAutomation: false,
    dedupKey,
    details: { pattern: 'frequent_order_cancellations', count, windowDays: cancellationWindowDays },
  })
}

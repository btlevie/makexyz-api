import { BaseTransformer } from '@adonisjs/core/transformers'
import type Order from '#models/order'
import OrderStatusHistory from '#models/order_status_history'
import Refund from '#models/refund'
import Shipment from '#models/shipment'
import VendorPayout from '#models/vendor_payout'
import AdminOrderTransformer from '#transformers/admin_order_transformer'
import VendorPayoutTransformer from '#transformers/vendor_payout_transformer'
import { orderPayment, refundableCents } from '#services/refund_service'

/**
 * One order with everything staff need to support it: lines, money, status
 * history, the customer payment and its refunds, shipments and the vendor
 * payout. Expects what AdminOrderTransformer expects, plus `items` (with
 * `projectFile`) and `quote` preloaded. No address: staff don't need it to
 * act here, so it stays out of the admin UI.
 */
export default class AdminOrderDetailTransformer extends BaseTransformer<Order> {
  async toObject() {
    const order = this.resource
    const [history, payment, shipments, payout] = await Promise.all([
      OrderStatusHistory.query()
        .where('orderId', order.id)
        .preload('changedBy')
        .orderBy('createdAt', 'asc')
        .orderBy('id', 'asc'),
      orderPayment(order),
      Shipment.query().where('orderId', order.id).orderBy('id', 'asc'),
      VendorPayout.query().where('orderId', order.id).preload('order').preload('vendor').first(),
    ])
    const refunds = payment
      ? await Refund.query().where('paymentId', payment.id).orderBy('createdAt', 'asc')
      : []
    const refundable =
      payment && payment.status === 'captured' ? (await refundableCents(payment)) / 100 : 0

    return {
      ...new AdminOrderTransformer(order).toObject(),
      quoteUuid: order.quote?.uuid ?? null,
      subtotal: order.subtotal,
      tax: order.tax,
      shippingMethod: order.shippingMethod,
      shippingFeeAmount: order.shippingFeeAmount,
      productionTimeBusinessDays: order.productionTimeBusinessDays,
      productionTimeFeeAmount: order.productionTimeFeeAmount,
      routingExpiresAt: order.routingExpiresAt,
      items: order.items.map((item) => ({
        description: item.description,
        lineKind: item.lineKind,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total,
        technology: item.projectFile?.technology ?? null,
      })),
      statusHistory: history.map((entry) => ({
        oldStatus: entry.oldStatus,
        newStatus: entry.newStatus,
        createdAt: entry.createdAt,
        changedBy: entry.changedBy
          ? { fullName: entry.changedBy.fullName, email: entry.changedBy.email }
          : null,
      })),
      payment: payment
        ? {
            provider: payment.provider,
            status: payment.status,
            amount: payment.amount,
            authorizedAt: payment.authorizedAt,
            capturedAt: payment.capturedAt,
            /** Dollars still refundable; 0 unless captured. */
            refundable: refundable.toFixed(2),
          }
        : null,
      refunds: refunds.map((refund) => ({
        amount: refund.amount,
        status: refund.status,
        reason: refund.reason,
        provider: refund.provider,
        createdAt: refund.createdAt,
      })),
      shipments: shipments.map((shipment) => ({
        uuid: shipment.uuid,
        carrier: shipment.carrier,
        trackingNumber: shipment.trackingNumber,
        trackingUrl: shipment.trackingUrl,
        status: shipment.status,
        shippedAt: shipment.shippedAt,
        deliveredAt: shipment.deliveredAt,
      })),
      payout: payout ? new VendorPayoutTransformer(payout).toObject() : null,
    }
  }
}

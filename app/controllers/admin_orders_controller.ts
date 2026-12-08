import type { HttpContext } from '@adonisjs/core/http'
import Order from '#models/order'
import OrderTransformer from '#transformers/order_transformer'
import { isAdmin } from '#services/project_grant_service'
import { ManualOrderError, markDeliveredByAdmin } from '#services/manual_order_service'
import { PaymentGatewayError } from '#services/payment_gateway_service'
import { issueRefund, RefundNotPossibleError } from '#services/refund_service'
import { adminMarkDeliveredValidator, adminRefundOrderValidator } from '#validators/manual_order'

/**
 * Admin order actions (docs/plans/manual_quotes.md, sections 6-7): issue a
 * refund (full or partial) through the payment provider, and confirm
 * delivery the carrier never reported. Same manual isAdmin() check as the
 * other admin controllers.
 */
export default class AdminOrdersController {
  /**
   * POST /v1/admin/orders/:uuid/refund. The provider's webhook then records
   * the Refund row (refund_service.ts#recordRefund) - a full refund marks the
   * order refunded, a partial one holds the vendor payout for review.
   */
  async refund(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const input = await request.validateUsing(adminRefundOrderValidator)
    const order = await Order.findBy('uuid', params.uuid)
    if (!order) {
      return response.notFound({ error: 'Order not found' })
    }
    try {
      const { amount, result } = await issueRefund(order, {
        amount: input.amount ?? null,
        reason: input.reason,
        actorUserId: auth.getUserOrFail().id,
      })
      return await serialize({
        orderUuid: order.uuid,
        amount,
        providerRefundId: result.providerRefundId,
        status: result.status,
      })
    } catch (error) {
      if (error instanceof RefundNotPossibleError) {
        return response.unprocessableEntity({ error: error.message })
      }
      if (error instanceof PaymentGatewayError) {
        return response.badGateway({ error: error.message })
      }
      throw error
    }
  }

  /** POST /v1/admin/orders/:uuid/mark-delivered - starts the vendor payout's hold period. */
  async markDelivered(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const { note } = await request.validateUsing(adminMarkDeliveredValidator)
    const order = await Order.findBy('uuid', params.uuid)
    if (!order) {
      return response.notFound({ error: 'Order not found' })
    }
    try {
      await markDeliveredByAdmin(order, auth.getUserOrFail(), note)
    } catch (error) {
      if (error instanceof ManualOrderError) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
    await order.load('items')
    return await serialize(OrderTransformer.transform(order))
  }
}

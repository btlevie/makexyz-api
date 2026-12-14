import type { HttpContext } from '@adonisjs/core/http'
import User from '#models/user'
import AdminUserTransformer from '#transformers/admin_user_transformer'
import AdminOrderTransformer from '#transformers/admin_order_transformer'
import { listUsers, ordersForUser } from '#services/admin_search_service'
import { adminListUsersValidator } from '#validators/admin_search'
import { suspendVendorValidator } from '#validators/admin_vendor'
import { isAdmin } from '#services/project_grant_service'
import {
  AccountSuspensionError,
  reinstateUser,
  suspendUser,
} from '#services/account_suspension_service'

/**
 * Account-wide suspension for any user, vendor or not (see
 * account_suspension_service.ts). A vendor's own suspend/reinstate
 * (AdminVendorsController) does the same through the vendor.
 */
export default class AdminUsersController {
  /** GET /v1/admin/users - newest first, paginated; ?q= matches email or name. */
  async index(ctx: HttpContext) {
    const { request, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const input = await request.validateUsing(adminListUsersValidator)
    const page = await listUsers(input)
    return await serialize(AdminUserTransformer.paginate(page.all(), page.getMeta()))
  }

  /** GET /v1/admin/users/:uuid - the account and the orders it placed as a customer. */
  async show(ctx: HttpContext) {
    const { params, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const user = await User.findBy('uuid', params.uuid)
    if (!user) {
      return response.notFound({ error: 'User not found' })
    }
    const orders = await ordersForUser(user)
    return await serialize({
      user: AdminUserTransformer.transform(user),
      orders: AdminOrderTransformer.transform(orders),
    })
  }

  async suspend(ctx: HttpContext) {
    const { params, request, response, serialize, auth } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const user = await User.findBy('uuid', params.uuid)
    if (!user) {
      return response.notFound({ error: 'User not found' })
    }
    const { reason } = await request.validateUsing(suspendVendorValidator)

    try {
      await suspendUser(user, reason, auth.getUserOrFail().id)
    } catch (error) {
      if (error instanceof AccountSuspensionError) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
    return await serialize(AdminUserTransformer.transform(user))
  }

  async reinstate(ctx: HttpContext) {
    const { params, response, serialize, auth } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const user = await User.findBy('uuid', params.uuid)
    if (!user) {
      return response.notFound({ error: 'User not found' })
    }

    try {
      await reinstateUser(user, auth.getUserOrFail().id)
    } catch (error) {
      if (error instanceof AccountSuspensionError) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
    return await serialize(AdminUserTransformer.transform(user))
  }
}

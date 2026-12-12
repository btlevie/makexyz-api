import type { HttpContext } from '@adonisjs/core/http'
import User from '#models/user'
import AdminUserTransformer from '#transformers/admin_user_transformer'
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

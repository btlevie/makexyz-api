import type { HttpContext } from '@adonisjs/core/http'
import { deleteAccountValidator } from '#validators/user'
import { archiveCustomerAccount, OpenOrdersError } from '#services/account_archive_service'
import {
  clearActiveRole,
  clearAdminAuth,
  forgetIdentity,
  loadIdentity,
  setActiveRole,
} from '#services/identity_service'

export default class AccountController {
  /**
   * Deletes the signed-in user's customer account - archived, not erased
   * (account_archive_service.ts). Needs the current password. A customer-only
   * account is signed out; a vendor/admin keeps their login, and the session
   * moves to their remaining role.
   */
  async destroy(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    const user = auth.getUserOrFail()
    const { password } = await request.validateUsing(deleteAccountValidator)

    const passwordOk = await user.verifyPassword(password).catch(() => false)
    if (!passwordOk) {
      return response.unprocessableEntity({
        errors: [{ field: 'password', rule: 'password', message: 'That password isn’t right' }],
      })
    }

    const { customer } = await loadIdentity(ctx)
    if (!customer) {
      return response.notFound({ error: 'This account has no customer profile to delete' })
    }

    try {
      const result = await archiveCustomerAccount(user, customer)
      forgetIdentity(ctx)
      if (result.userArchived) {
        await auth.use('web').logout()
        clearActiveRole(ctx)
        clearAdminAuth(ctx)
      } else {
        await setActiveRole(ctx)
      }
      return await serialize(result)
    } catch (error) {
      if (error instanceof OpenOrdersError) {
        return response.conflict({
          error: error.message,
          code: 'open_orders',
          orders: error.orderNumbers,
        })
      }
      throw error
    }
  }
}

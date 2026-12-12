import type { HttpContext } from '@adonisjs/core/http'
import AuditEvent from '#models/audit_event'
import UserTransformer from '#transformers/user_transformer'
import { switchRoleValidator } from '#validators/user'
import { activeRole, RoleNotAvailableError, setActiveRole } from '#services/identity_service'

/**
 * Switching the session between the customer and vendor roles (see
 * identity_service.ts). A session acts in one role at a time, and can only
 * switch when the user has both a Customer and a Vendor record.
 */
export default class AccountRoleController {
  /** PUT /v1/account/role - returns the user with the new activeRole. */
  async update(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    const user = auth.getUserOrFail()
    const { role } = await request.validateUsing(switchRoleValidator)
    const previous = await activeRole(ctx)

    try {
      await setActiveRole(ctx, role)
    } catch (error) {
      if (error instanceof RoleNotAvailableError) {
        return response.forbidden({ error: error.message, code: 'role_not_available' })
      }
      throw error
    }

    if (previous !== role) {
      await AuditEvent.create({
        entityType: 'user',
        entityId: user.id,
        eventType: 'updated',
        userId: user.id,
        payload: { action: 'role_switched', from: previous, to: role },
      })
    }

    return await serialize(UserTransformer.transform(user, ctx))
  }
}

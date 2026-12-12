import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { activeRole, type AccountRole } from '#services/identity_service'

/**
 * Gates a route group on the session's active role (identity_service.ts). A
 * user acting in the other role gets 403 `wrong_role` with the role needed,
 * so the frontend can offer to switch (PUT /v1/account/role). Runs after
 * middleware.auth().
 */
export default class RoleMiddleware {
  async handle(ctx: HttpContext, next: NextFn, options: { role: AccountRole }) {
    const role = await activeRole(ctx)
    if (role !== options.role) {
      return ctx.response.forbidden({
        error:
          options.role === 'vendor'
            ? 'Switch to your vendor account to do this'
            : 'Switch to your customer account to do this',
        code: 'wrong_role',
        requiredRole: options.role,
      })
    }
    return next()
  }
}

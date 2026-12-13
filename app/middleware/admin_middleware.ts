import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { resolveIsAdmin } from '#services/identity_service'

/**
 * Resolves whether the caller has admin powers (an active `admins` row and a
 * session started by admin-portal Google sign-in - identity_service.ts) once
 * per request, so isAdmin(ctx) in project_grant_service.ts can stay
 * synchronous, and refuses everyone else with 403 `admin_google_required` -
 * the admin portal sends that to its sign-in page. Each admin controller
 * keeps its own `if (!isAdmin(ctx))` 403 as a second layer. Runs after
 * middleware.auth().
 */
export default class AdminMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    if (!(await resolveIsAdmin(ctx))) {
      return ctx.response.forbidden({
        error: 'Sign in to the admin portal with your company Google account',
        code: 'admin_google_required',
      })
    }
    return next()
  }
}

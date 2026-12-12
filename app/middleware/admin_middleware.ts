import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { resolveIsAdmin } from '#services/identity_service'

/**
 * Resolves whether the caller is an active admin (an unrevoked `admins` row)
 * once per request, so isAdmin(ctx) in project_grant_service.ts can stay
 * synchronous. It doesn't reject: each admin controller keeps its own
 * `if (!isAdmin(ctx))` 403. Admin-session requirements (e.g. Google sign-in
 * for the admin portal) belong here. Runs after middleware.auth().
 */
export default class AdminMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    await resolveIsAdmin(ctx)
    return next()
  }
}

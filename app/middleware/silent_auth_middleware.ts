import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Silent auth middleware can be used as a global middleware to silent check
 * if the user is logged-in or not.
 *
 * The request continues as usual, even when the user is not logged-in.
 *
 * A session belonging to a deleted (archived) account is ended here: the
 * session may live in a cookie the server can't revoke, so every request
 * checks (account_archive_service.ts). Its access tokens were deleted when
 * the account was archived.
 */
export default class SilentAuthMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    await ctx.auth.check()
    if (ctx.auth.user?.archivedAt) {
      await ctx.auth.use('web').logout()
    }

    return next()
  }
}

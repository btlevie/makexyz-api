import User from '#models/user'
import { loginValidator } from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'
import UserTransformer from '#transformers/user_transformer'
import {
  clearActiveRole,
  clearAdminAuth,
  RoleNotAvailableError,
  setActiveRole,
} from '#services/identity_service'

export default class AccessTokensController {
  /**
   * Signs in on the web guard and starts the session in one role
   * (identity_service.ts): the requested `role`, or by default vendor for a
   * vendor with no customer profile, otherwise customer. A requested role the
   * account doesn't have falls back to that default.
   */
  async store(ctx: HttpContext) {
    const { request, serialize, auth } = ctx
    const { email, password, role } = await request.validateUsing(loginValidator)

    const user = await User.verifyCredentials(email, password)
    await auth.use('web').login(user)
    // A password sign-in never carries admin powers, even in a session that
    // earlier signed in to the admin portal (identity_service.ts#resolveIsAdmin).
    clearAdminAuth(ctx)
    try {
      await setActiveRole(ctx, role)
    } catch (error) {
      // Asked for a role the account doesn't have - start in the default;
      // the response's activeRole says which.
      if (!(error instanceof RoleNotAvailableError)) throw error
      await setActiveRole(ctx)
    }

    return serialize({
      user: UserTransformer.transform(user, ctx),
    })
  }

  async destroy(ctx: HttpContext) {
    const user = ctx.auth.getUserOrFail()
    if (user.currentAccessToken) {
      await User.accessTokens.delete(user, user.currentAccessToken.identifier)
    } else {
      // A session sign-in (the web guard) - end it, not just its role.
      await ctx.auth.use('web').logout()
    }
    clearActiveRole(ctx)
    clearAdminAuth(ctx)

    return {
      message: 'Logged out successfully',
    }
  }
}

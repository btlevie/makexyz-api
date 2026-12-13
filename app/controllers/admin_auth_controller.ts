import type { HttpContext } from '@adonisjs/core/http'
import string from '@adonisjs/core/helpers/string'
import { safeEqual } from '@adonisjs/core/helpers'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import {
  exchangeGoogleCode,
  googleAuthorizationUrl,
  googleOAuthConfig,
  type GoogleOAuthConfig,
} from '#services/google_oauth_service'
import { acceptAdminInvitationByGoogle, findUserByEmail } from '#services/invitation_service'
import { identityFor, markAdminAuth, setActiveRole } from '#services/identity_service'

/** Where the redirect step keeps the OAuth `state` until the callback checks it. */
const STATE_SESSION_KEY = 'adminOAuthState'

/**
 * Why a sign-in failed, as the admin portal's /login?error= code. Never says
 * whether an account exists: a non-admin and an unknown email are both
 * `not_admin`.
 */
type FailureCode =
  | 'unavailable'
  | 'cancelled'
  | 'state'
  | 'google'
  | 'unverified'
  | 'wrong_domain'
  | 'not_admin'
  | 'suspended'

/**
 * Admin portal sign-in: Google Workspace only, for an account on
 * ADMIN_GOOGLE_DOMAIN with an active admins row (or a pending admin
 * invitation, accepted here). Both routes are reached through the admin
 * portal's /api proxy, so the session cookie set here belongs to the admin
 * portal's host. A session started here carries admin powers
 * (identity_service.ts#markAdminAuth); a password session never does.
 */
export default class AdminAuthController {
  /** Sends the browser to Google's account picker. */
  async redirect(ctx: HttpContext) {
    const config = googleOAuthConfig()
    if (!config) {
      return this.unavailable(ctx)
    }
    const state = string.random(32)
    ctx.session.put(STATE_SESSION_KEY, state)
    return this.go(ctx, googleAuthorizationUrl(config, state))
  }

  /** Google's redirect back: checks the account, signs it in, and returns to the portal. */
  async callback(ctx: HttpContext) {
    const { request, session, auth } = ctx
    const config = googleOAuthConfig()
    if (!config) {
      return this.unavailable(ctx)
    }

    // One use per state, matched in constant time.
    const expected = session.pull(STATE_SESSION_KEY) as string | undefined
    const state = request.input('state')
    if (!expected || typeof state !== 'string' || !safeEqual(state, expected)) {
      return this.fail(ctx, config, 'state')
    }
    if (request.input('error')) {
      return this.fail(ctx, config, 'cancelled')
    }
    const code = request.input('code')
    if (typeof code !== 'string' || !code) {
      return this.fail(ctx, config, 'google')
    }

    let profile
    try {
      profile = await exchangeGoogleCode(config, code)
    } catch (error) {
      logger.warn({ err: error }, 'admin google sign-in: code exchange failed')
      return this.fail(ctx, config, 'google')
    }

    const email = profile.email.trim().toLowerCase()
    if (!profile.emailVerified) {
      return this.fail(ctx, config, 'unverified')
    }
    // The hd claim marks a Workspace account; the email check guards against
    // an alias on another domain.
    if (
      profile.hostedDomain?.toLowerCase() !== config.domain ||
      !email.endsWith(`@${config.domain}`)
    ) {
      return this.fail(ctx, config, 'wrong_domain')
    }

    let user = await findUserByEmail(email)
    const identity = user ? await identityFor(user) : null
    if (!identity?.admin) {
      try {
        user = await acceptAdminInvitationByGoogle(email, profile.name)
      } catch (error) {
        logger.warn({ err: error }, 'admin google sign-in: accepting the invitation failed')
        user = null
      }
      if (!user) {
        return this.fail(ctx, config, 'not_admin')
      }
    }
    if (user!.isSuspended) {
      return this.fail(ctx, config, 'suspended')
    }

    await auth.use('web').login(user!)
    markAdminAuth(ctx, user!)
    await setActiveRole(ctx)
    return this.go(ctx, `${config.adminAppUrl}/`)
  }

  /**
   * Sign-in isn't configured (a Google setting missing): back to the portal's
   * login page with `unavailable` when its address is known, else a plain 503.
   */
  private unavailable(ctx: HttpContext) {
    const appUrl = env.get('ADMIN_APP_URL')?.replace(/\/+$/, '')
    if (!appUrl) {
      return ctx.response.serviceUnavailable({ error: 'Admin sign-in is not configured' })
    }
    return this.go(ctx, `${appUrl}/login?error=unavailable`)
  }

  private fail(ctx: HttpContext, config: GoogleOAuthConfig, code: FailureCode) {
    return this.go(ctx, `${config.adminAppUrl}/login?error=${code}`)
  }

  /**
   * Redirects to exactly `url`. config/app.ts forwards the request's query
   * string on redirects by default - here that would carry Google's `code`
   * and `state` onto the admin portal's URL (and browser history).
   */
  private go(ctx: HttpContext, url: string) {
    return ctx.response.redirect().withQs(false).toPath(url)
  }
}

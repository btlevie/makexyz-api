/**
 * Google sign-in for the admin portal (admin_auth_controller.ts) - the OAuth
 * 2.0 authorization-code flow, done directly: the browser goes to Google's
 * consent page, comes back with a code, and we exchange that code at Google's
 * token endpoint and read the account from Google's userinfo endpoint. Both
 * calls go server-to-server over TLS to Google, so the profile is trusted
 * without verifying an ID-token signature ourselves.
 *
 * In test env the exchange is the in-memory fake below (no network), same
 * pattern as payment_gateway_service.ts.
 */
import env from '#start/env'

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'

/** The Google account behind a completed sign-in. */
export interface GoogleProfile {
  email: string
  emailVerified: boolean
  /** The Workspace domain (`hd` claim); null for a personal Google account. */
  hostedDomain: string | null
  name: string | null
}

export class GoogleOAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GoogleOAuthError'
  }
}

/** Every setting admin sign-in needs - unset (outside production) = unavailable. */
export function googleOAuthConfig() {
  const clientId = env.get('GOOGLE_OAUTH_CLIENT_ID')
  const clientSecret = env.get('GOOGLE_OAUTH_CLIENT_SECRET')
  const domain = env.get('ADMIN_GOOGLE_DOMAIN')
  const appUrl = env.get('ADMIN_APP_URL')
  if (!clientId || !clientSecret || !domain || !appUrl) return null
  const adminAppUrl = appUrl.replace(/\/+$/, '')
  return {
    clientId,
    clientSecret,
    domain: domain.trim().toLowerCase(),
    adminAppUrl,
    // The callback goes through the admin portal's /api proxy, so the session
    // cookie it sets belongs to the admin portal's host.
    redirectUri: `${adminAppUrl}/api/v1/admin-auth/google/callback`,
  }
}

export type GoogleOAuthConfig = NonNullable<ReturnType<typeof googleOAuthConfig>>

/** Google's consent page for this sign-in, carrying `state` back to the callback. */
export function googleAuthorizationUrl(config: GoogleOAuthConfig, state: string): string {
  const url = new URL(AUTHORIZE_URL)
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    // A hint to Google's account picker only - the callback enforces the domain.
    hd: config.domain,
    prompt: 'select_account',
  }).toString()
  return url.toString()
}

interface GoogleCodeExchanger {
  exchange(config: GoogleOAuthConfig, code: string): Promise<GoogleProfile>
}

class LiveGoogleCodeExchanger implements GoogleCodeExchanger {
  async exchange(config: GoogleOAuthConfig, code: string): Promise<GoogleProfile> {
    const tokenResponse = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
      }),
    })
    if (!tokenResponse.ok) {
      throw new GoogleOAuthError(`Google token exchange failed (${tokenResponse.status})`)
    }
    const token = (await tokenResponse.json()) as { access_token?: string }
    if (!token.access_token) {
      throw new GoogleOAuthError('Google token exchange returned no access token')
    }

    const userinfoResponse = await fetch(USERINFO_URL, {
      headers: { authorization: `Bearer ${token.access_token}` },
    })
    if (!userinfoResponse.ok) {
      throw new GoogleOAuthError(`Google userinfo failed (${userinfoResponse.status})`)
    }
    const info = (await userinfoResponse.json()) as {
      email?: string
      email_verified?: boolean | string
      hd?: string
      name?: string
    }
    if (!info.email) {
      throw new GoogleOAuthError('Google userinfo returned no email')
    }
    return {
      email: info.email,
      emailVerified: info.email_verified === true || info.email_verified === 'true',
      hostedDomain: info.hd ?? null,
      name: info.name ?? null,
    }
  }
}

/**
 * Test double: register the profile a code should resolve to; an unknown
 * code fails the way a rejected exchange would.
 */
export class FakeGoogleCodeExchanger implements GoogleCodeExchanger {
  private profiles = new Map<string, GoogleProfile>()

  register(code: string, profile: Partial<GoogleProfile> & { email: string }) {
    this.profiles.set(code, {
      emailVerified: true,
      hostedDomain: profile.email.split('@')[1] ?? null,
      name: null,
      ...profile,
    })
  }

  clear() {
    this.profiles.clear()
  }

  async exchange(_config: GoogleOAuthConfig, code: string): Promise<GoogleProfile> {
    const profile = this.profiles.get(code)
    if (!profile) throw new GoogleOAuthError('Unknown code')
    // One use per code, like Google's.
    this.profiles.delete(code)
    return profile
  }
}

export const fakeGoogleCodeExchanger = new FakeGoogleCodeExchanger()

/** Exchanges a callback's code for the Google account that signed in. */
export function exchangeGoogleCode(config: GoogleOAuthConfig, code: string) {
  const exchanger: GoogleCodeExchanger =
    env.get('NODE_ENV') === 'test' ? fakeGoogleCodeExchanger : new LiveGoogleCodeExchanger()
  return exchanger.exchange(config, code)
}

import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import Admin from '#models/admin'
import Customer from '#models/customer'
import Invitation from '#models/invitation'
import User from '#models/user'
import { fakeGoogleCodeExchanger, type GoogleProfile } from '#services/google_oauth_service'
import { ADMIN_AUTH_SESSION_KEY } from '#services/identity_service'
import { openInstantOrder } from '#tests/helpers/identity'
import mail from '@adonisjs/mail/services/main'
import InvitationNotification from '#mails/invitation_notification'
import { expectStatus, invitationLinkFor, makeAdmin, signupAs } from '#tests/helpers/vendors'

const ADMIN_APP = 'http://localhost:3001'

/** A user on the company domain (ADMIN_GOOGLE_DOMAIN=makexyz.com in .env.test) with an admins row. */
async function companyAdmin(local = `admin-${string.random(8).toLowerCase()}`) {
  const user = await User.create({
    uuid: string.uuid(),
    email: `${local}@makexyz.com`,
    password: 'password123',
    fullName: 'Staff Person',
  })
  await makeAdmin(user)
  return user
}

/**
 * The whole admin-portal sign-in, the way the browser does it: the redirect
 * step (which stores `state` in the session), then Google's redirect back to
 * the callback with that state and a code the fake exchanger resolves to
 * `profile`.
 */
async function googleSignIn(
  client: any,
  profile: Partial<GoogleProfile> & { email: string },
  session: Record<string, any> = {}
) {
  const start = await client.get('/v1/admin-auth/google/redirect').withSession(session).redirects(0)
  start.assertStatus(302)
  const google = new URL(start.header('location')!)
  const state = google.searchParams.get('state')!
  const code = string.random(16)
  fakeGoogleCodeExchanger.register(code, profile)
  return client
    .get(`/v1/admin-auth/google/callback?state=${state}&code=${code}`)
    .withSession(start.session())
    .redirects(0)
}

/** A successful admin-portal sign-in's session. */
async function googleSession(client: any, profile: Partial<GoogleProfile> & { email: string }) {
  const response = await googleSignIn(client, profile)
  response.assertStatus(302)
  return response.session()
}

/** Password sign-in through the public login endpoint, for its session. */
async function passwordSignIn(client: any, email: string, session: Record<string, any> = {}) {
  const response = await client
    .post('/v1/auth/login')
    .withSession(session)
    .json({ email, password: 'password123' })
  response.assertStatus(200)
  return response.session()
}

async function adminStatus(client: any, session: Record<string, any>) {
  const response = await client.get('/v1/admin/vendors').withSession(session)
  return response.status() as number
}

test.group('Identity | admin portal Google sign-in', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    fakeGoogleCodeExchanger.clear()
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('the redirect sends the browser to Google with state and the domain hint', async ({
    client,
    assert,
  }) => {
    const response = await client.get('/v1/admin-auth/google/redirect').redirects(0)

    response.assertStatus(302)
    const url = new URL(response.header('location')!)
    assert.equal(url.origin, 'https://accounts.google.com')
    assert.equal(url.searchParams.get('hd'), 'makexyz.com')
    assert.equal(
      url.searchParams.get('redirect_uri'),
      `${ADMIN_APP}/api/v1/admin-auth/google/callback`
    )
    assert.equal(url.searchParams.get('state'), response.session().adminOAuthState)
  })

  test('a company admin signs in and gets admin powers', async ({ client, assert }) => {
    const user = await companyAdmin()

    const response = await googleSignIn(client, { email: user.email, name: 'Staff Person' })

    response.assertStatus(302)
    assert.equal(response.header('location'), `${ADMIN_APP}/`)
    const session = response.session()
    assert.equal(session[ADMIN_AUTH_SESSION_KEY], user.id)
    assert.equal(await adminStatus(client, session), 200)
  })

  test('refuses accounts that are not company admins, without saying which', async ({
    client,
    assert,
  }) => {
    const admin = await companyAdmin()
    const notAdmin = await User.create({
      uuid: string.uuid(),
      email: 'not-admin@makexyz.com',
      password: 'password123',
    })

    const cases: Array<[Partial<GoogleProfile> & { email: string }, string]> = [
      // Company domain, but no admins row - and an email with no account at all.
      [{ email: notAdmin.email }, 'not_admin'],
      [{ email: 'nobody@makexyz.com' }, 'not_admin'],
      // A personal Google account, even one whose email matches an admin.
      [{ email: 'someone@gmail.com', hostedDomain: null }, 'wrong_domain'],
      [{ email: admin.email, hostedDomain: null }, 'wrong_domain'],
      [{ email: admin.email, hostedDomain: 'evil.com' }, 'wrong_domain'],
      [{ email: admin.email, emailVerified: false }, 'unverified'],
    ]
    for (const [profile, code] of cases) {
      const response = await googleSignIn(client, profile)
      response.assertStatus(302)
      assert.equal(response.header('location'), `${ADMIN_APP}/login?error=${code}`)
      const session = response.session()
      assert.isUndefined(session[ADMIN_AUTH_SESSION_KEY])
      assert.notEqual(await adminStatus(client, session), 200)
    }
  })

  test('a suspended admin is refused', async ({ client, assert }) => {
    const user = await companyAdmin()
    user.merge({ suspendedAt: DateTime.now(), suspensionReason: 'x' })
    await user.save()

    const response = await googleSignIn(client, { email: user.email })

    assert.equal(response.header('location'), `${ADMIN_APP}/login?error=suspended`)
  })

  test('the callback needs the state from this session, once', async ({ client, assert }) => {
    const user = await companyAdmin()
    const start = await client.get('/v1/admin-auth/google/redirect').redirects(0)
    const state = new URL(start.header('location')!).searchParams.get('state')!
    fakeGoogleCodeExchanger.register('code-a', { email: user.email })
    fakeGoogleCodeExchanger.register('code-b', { email: user.email })

    // Another browser (no state in its session), and a forged state.
    const noSession = await client
      .get(`/v1/admin-auth/google/callback?state=${state}&code=code-a`)
      .redirects(0)
    assert.equal(noSession.header('location'), `${ADMIN_APP}/login?error=state`)
    const forged = await client
      .get(`/v1/admin-auth/google/callback?state=forged&code=code-a`)
      .withSession(start.session())
      .redirects(0)
    assert.equal(forged.header('location'), `${ADMIN_APP}/login?error=state`)

    // A failed check still uses up the state.
    const replay = await client
      .get(`/v1/admin-auth/google/callback?state=${state}&code=code-b`)
      .withSession(forged.session())
      .redirects(0)
    assert.equal(replay.header('location'), `${ADMIN_APP}/login?error=state`)
  })

  test('a declined consent or a failed exchange is refused', async ({ client, assert }) => {
    const start = await client.get('/v1/admin-auth/google/redirect').redirects(0)
    const state = new URL(start.header('location')!).searchParams.get('state')!
    const declined = await client
      .get(`/v1/admin-auth/google/callback?state=${state}&error=access_denied`)
      .withSession(start.session())
      .redirects(0)
    assert.equal(declined.header('location'), `${ADMIN_APP}/login?error=cancelled`)

    const again = await client.get('/v1/admin-auth/google/redirect').redirects(0)
    const state2 = new URL(again.header('location')!).searchParams.get('state')!
    const unknownCode = await client
      .get(`/v1/admin-auth/google/callback?state=${state2}&code=never-issued`)
      .withSession(again.session())
      .redirects(0)
    assert.equal(unknownCode.header('location'), `${ADMIN_APP}/login?error=google`)
  })

  test('a password session never has admin powers, but still works as a customer', async ({
    client,
    assert,
  }) => {
    const user = await companyAdmin()
    const customer = await Customer.create({ uuid: string.uuid(), userId: user.id })
    const ownOrder = await openInstantOrder(customer)
    const stranger = await signupAs(client, 'customer')
    const strangerCustomer = await Customer.findByOrFail('userId', stranger.user.id)
    const strangersOrder = await openInstantOrder(strangerCustomer)

    const session = await passwordSignIn(client, user.email)

    const admin = await client.get('/v1/admin/vendors').withSession(session)
    admin.assertStatus(403)
    assert.equal((admin.body() as any).code, 'admin_google_required')
    // No admin reach outside the admin group either.
    await client
      .get(`/v1/orders/${strangersOrder.order.orderNumber}`)
      .withSession(session)
      .then((response: any) => response.assertStatus(404))

    // Their own customer side works as normal.
    await client
      .get(`/v1/orders/${ownOrder.order.orderNumber}`)
      .withSession(session)
      .then((response: any) => response.assertStatus(200))
    const profile = await client.get('/v1/account/profile').withSession(session)
    profile.assertStatus(200)
    assert.equal((profile.body() as any).data.activeRole, 'customer')

    // The same user signed in through the admin portal reaches it.
    const google = await googleSession(client, { email: user.email })
    await client
      .get(`/v1/orders/${strangersOrder.order.orderNumber}`)
      .withSession(google)
      .then((response: any) => response.assertStatus(200))
  })

  test('a password sign-in or logout in the same session drops admin powers', async ({
    client,
    assert,
  }) => {
    const user = await companyAdmin()
    const other = await companyAdmin()

    const google = await googleSession(client, { email: user.email })
    assert.equal(await adminStatus(client, google), 200)

    // Signing in with a password - as anyone - in that session clears it.
    const asOther = await passwordSignIn(client, other.email, google)
    assert.isUndefined(asOther[ADMIN_AUTH_SESSION_KEY])
    assert.equal(await adminStatus(client, asOther), 403)

    // A marker left for another user grants nothing.
    assert.equal(await adminStatus(client, { ...asOther, [ADMIN_AUTH_SESSION_KEY]: user.id }), 403)

    const again = await googleSession(client, { email: user.email })
    const logout = await client.post('/v1/account/logout').withSession(again)
    logout.assertStatus(200)
    const after = logout.session()
    assert.isUndefined(after[ADMIN_AUTH_SESSION_KEY])
    assert.notEqual(await adminStatus(client, after), 200)
  })

  test('a revoked admin row grants nothing, even with a Google session', async ({
    client,
    assert,
  }) => {
    const user = await companyAdmin()
    const session = await googleSession(client, { email: user.email })
    await Admin.query().where('userId', user.id).update({ revoked_at: DateTime.now().toSQL() })

    assert.equal(await adminStatus(client, session), 403)
  })
})

test.group('Identity | admin invitations and Google sign-in', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    fakeGoogleCodeExchanger.clear()
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  async function inviteAdmin(client: any, adminSession: any, email: string) {
    return client
      .post('/v1/admin/invitations')
      .withSession(adminSession)
      .json({ email, role: 'admin' })
  }

  test('admin invites must be to a company address', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')

    const personal = await inviteAdmin(client, admin.session, 'someone@gmail.com')
    personal.assertStatus(422)
    const lookalike = await inviteAdmin(client, admin.session, 'someone@makexyz.com.evil.com')
    lookalike.assertStatus(422)
    assert.lengthOf(await Invitation.all(), 0)

    const company = await inviteAdmin(client, admin.session, 'New.Hire@MakeXYZ.com')
    company.assertStatus(200)

    // Vendor invites are unaffected.
    const vendor = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: 'vendor@gmail.com', role: 'vendor' })
    vendor.assertStatus(200)
  })

  test('an admin invite emails the admin portal, not the invite page', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const { mails } = mail.fake()
    try {
      const invited = await inviteAdmin(client, admin.session, 'new-hire@makexyz.com')
      invited.assertStatus(200)
      assert.isTrue((invited.body() as any).data.emailSent)

      const sent = mails.sent(
        (m) => m instanceof InvitationNotification
      ) as InvitationNotification[]
      assert.lengthOf(sent, 1)
      assert.equal(sent[0].role, 'admin')
      // Google sign-in there accepts it (see the tests below).
      assert.equal(sent[0].actionUrl, 'http://localhost:3001')
    } finally {
      mail.restore()
    }
  })

  test('an admin invite cannot be accepted with a password', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const invited = await inviteAdmin(client, admin.session, 'new-hire@makexyz.com')
    invited.assertStatus(200)
    const show = await client.get(await invitationLinkFor('new-hire@makexyz.com'))
    show.assertStatus(200)

    const response = await client
      .post((show.body() as any).data.acceptUrl)
      .json({ password: 'password123', passwordConfirmation: 'password123' })

    response.assertStatus(409)
    assert.equal((response.body() as any).code, 'admin_use_google')
    assert.isNull(await User.findBy('email', 'new-hire@makexyz.com'))
  })

  test('the first Google sign-in accepts a pending admin invite', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    await expectStatus(inviteAdmin(client, admin.session, 'new-hire@makexyz.com'), 200)

    const response = await googleSignIn(client, {
      email: 'new-hire@makexyz.com',
      name: 'New Hire',
    })

    assert.equal(response.header('location'), `${ADMIN_APP}/`)
    const user = await User.findByOrFail('email', 'new-hire@makexyz.com')
    assert.equal(user.fullName, 'New Hire')
    assert.isNotNull(user.emailVerifiedAt)
    assert.lengthOf(await Admin.query().where('userId', user.id).whereNull('revokedAt'), 1)
    const invitation = await Invitation.findByOrFail('email', 'new-hire@makexyz.com')
    assert.equal(invitation.acceptedUserId, user.id)
    assert.equal(await adminStatus(client, response.session()), 200)
  })

  test('an existing account gets its revoked admin row back through an invite', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const user = await User.create({
      uuid: string.uuid(),
      email: 'returning@makexyz.com',
      password: 'password123',
    })
    const passwordBefore = user.password
    const revoked = await Admin.create({
      uuid: string.uuid(),
      userId: user.id,
      revokedAt: DateTime.now(),
    })

    // Revoked: Google sign-in alone is refused.
    const refused = await googleSignIn(client, { email: user.email })
    assert.equal(refused.header('location'), `${ADMIN_APP}/login?error=not_admin`)

    await expectStatus(inviteAdmin(client, admin.session, user.email), 200)
    const response = await googleSignIn(client, { email: user.email })

    assert.equal(response.header('location'), `${ADMIN_APP}/`)
    await revoked.refresh()
    assert.isNull(revoked.revokedAt)
    assert.lengthOf(await Admin.query().where('userId', user.id), 1)
    // No password set or changed for an existing account.
    await user.refresh()
    assert.equal(user.password, passwordBefore)
  })
})

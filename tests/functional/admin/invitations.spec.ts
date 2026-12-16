import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import env from '#start/env'
import InvitationNotification from '#mails/invitation_notification'
import Invitation from '#models/invitation'
import User from '#models/user'
import Vendor from '#models/vendor'
import {
  acceptInviteLink,
  inviteLinkPath,
  invitationLinkFor,
  makeAdmin,
  signupAs,
  expectStatus,
} from '#tests/helpers/vendors'

async function createUser(email: string) {
  return User.create({ uuid: string.uuid(), email, password: 'password123' })
}

test.group('Admin | invitations', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    return async () => {
      mail.restore()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  /** The invitation emails `mails` recorded, oldest first. */
  function invitationEmails(mails: ReturnType<typeof mail.fake>['mails']) {
    return mails.sent((sent) => sent instanceof InvitationNotification) as InvitationNotification[]
  }

  test('non-admins cannot invite', async ({ client }) => {
    const customer = await signupAs(client, 'customer')

    const response = await client
      .post('/v1/admin/invitations')
      .withSession(customer.session)
      .json({ email: 'vendor@example.com', role: 'vendor' })

    response.assertStatus(403)
  })

  test('creates an invitation and emails the invite page URL carrying the signed link', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const { mails } = mail.fake()

    const response = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: '  Vendor@Example.com ', role: 'vendor' })

    response.assertStatus(200)
    const data = (response.body() as any).data
    assert.equal(data.invitation.email, 'vendor@example.com')
    assert.equal(data.invitation.role, 'vendor')
    assert.equal(data.invitation.status, 'pending')
    assert.equal(data.invitation.invitedBy.uuid, admin.user.uuid)
    assert.isTrue(data.emailSent)
    // The link goes to the invitee, not back to the admin.
    assert.notProperty(data, 'inviteUrl')

    const [email] = invitationEmails(mails)
    assert.lengthOf(invitationEmails(mails), 1)
    email.build()
    assert.deepEqual(email.message.toJSON().message.to, ['vendor@example.com'])
    assert.equal(email.role, 'vendor')
    assert.isTrue(email.actionUrl.startsWith('http://localhost:3000/invite?link='))
    // No personal data in the link - just the invite uuid and its signature.
    assert.notInclude(inviteLinkPath(email.actionUrl), 'example.com')
    await expectStatus(client.get(inviteLinkPath(email.actionUrl)), 200)
  })

  test('returns the link to the admin when the invitation email fails', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const send = mail.send
    mail.send = async () => {
      throw new Error('SES is down')
    }

    try {
      const response = await client
        .post('/v1/admin/invitations')
        .withSession(admin.session)
        .json({ email: 'vendor@example.com', role: 'vendor' })

      response.assertStatus(200)
      const data = (response.body() as any).data
      assert.isFalse(data.emailSent)
      assert.isTrue(data.inviteUrl.startsWith('http://localhost:3000/invite?link='))
      // The invitation stands - the admin can share the link or resend.
      assert.equal(data.invitation.status, 'pending')
      await expectStatus(client.get(inviteLinkPath(data.inviteUrl)), 200)
    } finally {
      mail.send = send
    }
  })

  test('never emails a link without the invite page configured', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const { mails } = mail.fake()
    const page = env.get('ACCOUNT_INVITE_URL')
    env.set('ACCOUNT_INVITE_URL', '')

    try {
      const response = await client
        .post('/v1/admin/invitations')
        .withSession(admin.session)
        .json({ email: 'vendor@example.com', role: 'vendor' })

      response.assertStatus(200)
      const data = (response.body() as any).data
      // A bare path in an email becomes a dead `http:///...` link, so none is sent
      // and the admin gets the path instead.
      assert.isFalse(data.emailSent)
      assert.lengthOf(invitationEmails(mails), 0)
      assert.isTrue(data.inviteUrl.startsWith('/v1/auth/invitations/'))
    } finally {
      env.set('ACCOUNT_INVITE_URL', page!)
    }
  })

  test('invites an existing account, saying the vendor record will be attached to it', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    await createUser('Customer@Example.com')
    const { mails } = mail.fake()

    const response = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: 'customer@example.com', role: 'vendor' })

    response.assertStatus(200)
    assert.isTrue((response.body() as any).data.existingAccount)
    // The email tells them to sign in rather than create an account.
    const [email] = invitationEmails(mails)
    email.build()
    assert.include(email.message.toJSON().message.text as string, 'already have a MakeXYZ account')
    assert.lengthOf(await Invitation.all(), 1)
    // Nothing is attached until the account holder accepts.
    assert.lengthOf(await Vendor.all(), 0)
  })

  test('refuses an admin invite for an email that is already an admin', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    // Admin invites go to company addresses (ADMIN_GOOGLE_DOMAIN).
    const existing = await User.create({
      uuid: string.uuid(),
      email: 'existing-admin@makexyz.com',
      password: 'password123',
    })
    await makeAdmin(existing)

    const response = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: existing.email, role: 'admin' })

    response.assertStatus(409)
    assert.lengthOf(await Invitation.all(), 0)
  })

  test('refuses an admin invite to an address off the company domain', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')

    const response = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: 'staff@example.com', role: 'admin' })

    response.assertStatus(422)
    assert.lengthOf(await Invitation.all(), 0)
  })

  test('refuses an email that is already a vendor, pointing at the vendor', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const user = await createUser('vendor@example.com')
    const vendor = await Vendor.create({ uuid: string.uuid(), userId: user.id })

    const response = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: 'vendor@example.com', role: 'vendor' })

    response.assertStatus(409)
    assert.equal((response.body() as any).vendorUuid, vendor.uuid)
  })

  test('re-inviting a pending email returns the same invitation with a fresh link', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const { mails } = mail.fake()
    const invite = (email: string) =>
      client
        .post('/v1/admin/invitations')
        .withSession(admin.session)
        .json({ email, role: 'vendor' })

    const first = await invite('vendor@example.com')
    const second = await invite('VENDOR@example.com')

    second.assertStatus(200)
    assert.equal(
      (second.body() as any).data.invitation.uuid,
      (first.body() as any).data.invitation.uuid
    )
    assert.lengthOf(await Invitation.all(), 1)
    // Each invite emails a link; both point at the same pending row, so both still work.
    const emails = invitationEmails(mails)
    assert.lengthOf(emails, 2)
    for (const email of emails) {
      await expectStatus(client.get(inviteLinkPath(email.actionUrl)), 200)
    }
  })

  test('resend pushes the expiry out and revives an expired invitation', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const created = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: 'vendor@example.com', role: 'vendor' })
    const invitation = await Invitation.findByOrFail(
      'uuid',
      (created.body() as any).data.invitation.uuid
    )
    invitation.expiresAt = DateTime.now().minus({ days: 1 })
    await invitation.save()
    const { mails } = mail.fake()

    const response = await client
      .post(`/v1/admin/invitations/${invitation.uuid}/resend`)
      .withSession(admin.session)

    response.assertStatus(200)
    assert.equal((response.body() as any).data.invitation.status, 'pending')
    await invitation.refresh()
    assert.isTrue(invitation.expiresAt > DateTime.now().plus({ days: 6 }))
    assert.isTrue((response.body() as any).data.emailSent)
    const emails = invitationEmails(mails)
    assert.lengthOf(emails, 1)
    await expectStatus(client.get(inviteLinkPath(emails[0].actionUrl)), 200)
  })

  test('accepted and revoked invitations cannot be resent or revoked', async ({ client }) => {
    const admin = await signupAs(client, 'admin')
    const accepted = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: 'accepted@example.com', role: 'vendor' })
    await expectStatus(
      acceptInviteLink(client, await invitationLinkFor('accepted@example.com')),
      200
    )
    const acceptedUuid = (accepted.body() as any).data.invitation.uuid

    await expectStatus(
      client.post(`/v1/admin/invitations/${acceptedUuid}/resend`).withSession(admin.session),
      409
    )
    await expectStatus(
      client.post(`/v1/admin/invitations/${acceptedUuid}/revoke`).withSession(admin.session),
      409
    )

    const revoked = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: 'revoked@example.com', role: 'vendor' })
    const revokedUuid = (revoked.body() as any).data.invitation.uuid
    await expectStatus(
      client.post(`/v1/admin/invitations/${revokedUuid}/revoke`).withSession(admin.session),
      200
    )
    await expectStatus(
      client.post(`/v1/admin/invitations/${revokedUuid}/resend`).withSession(admin.session),
      409
    )
  })

  test('lists invitations, filterable by derived status', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    for (const email of ['a@example.com', 'b@example.com', 'c@example.com']) {
      await client
        .post('/v1/admin/invitations')
        .withSession(admin.session)
        .json({ email, role: 'vendor' })
    }
    const b = await Invitation.findByOrFail('email', 'b@example.com')
    b.revokedAt = DateTime.now()
    await b.save()
    const c = await Invitation.findByOrFail('email', 'c@example.com')
    c.expiresAt = DateTime.now().minus({ hours: 1 })
    await c.save()

    const all = await client.get('/v1/admin/invitations').withSession(admin.session)
    all.assertStatus(200)
    assert.lengthOf((all.body() as any).data, 3)

    const statuses: Record<string, string> = {
      pending: 'a@example.com',
      revoked: 'b@example.com',
      expired: 'c@example.com',
    }
    for (const [status, email] of Object.entries(statuses)) {
      const filtered = await client
        .get('/v1/admin/invitations')
        .qs({ status })
        .withSession(admin.session)
      filtered.assertStatus(200)
      assert.deepEqual(
        (filtered.body() as any).data.map((invitation: { email: string }) => invitation.email),
        [email]
      )
    }

    await expectStatus(
      client.get('/v1/admin/invitations').qs({ status: 'bogus' }).withSession(admin.session),
      422
    )
  })
})

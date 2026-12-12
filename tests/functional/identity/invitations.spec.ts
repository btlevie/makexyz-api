import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import hash from '@adonisjs/core/services/hash'
import { DateTime } from 'luxon'
import Admin from '#models/admin'
import Invitation from '#models/invitation'
import User from '#models/user'
import Vendor from '#models/vendor'
import { inviteLinkPath, inviteVendor, signupAs } from '#tests/helpers/vendors'

async function inviteAdmin(client: any, adminSession: any, email: string) {
  const response = await client
    .post('/v1/admin/invitations')
    .withSession(adminSession)
    .json({ email, role: 'admin' })
  response.assertStatus(200)
  return inviteLinkPath(response.body().data.inviteUrl)
}

async function acceptUrlFor(client: any, link: string) {
  const show = await client.get(link)
  show.assertStatus(200)
  return show.body().data as { acceptUrl: string; existingAccount: boolean }
}

/** Invitations attach a Vendor or Admin row to an existing account (invitation_service.ts). */
test.group('Identity | invitations to existing accounts', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('a customer accepts a vendor invite signed in, and becomes both', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const customer = await signupAs(client, 'customer')
    const passwordBefore = customer.user.password

    const link = await inviteVendor(client, admin.session, customer.user.email)
    const { acceptUrl, existingAccount } = await acceptUrlFor(client, link)
    assert.isTrue(existingAccount)

    const response = await client.post(acceptUrl).withSession(customer.session).json({})

    response.assertStatus(200)
    const user = (response.body() as any).data.user
    assert.equal(user.activeRole, 'vendor')
    assert.deepEqual(user.availableRoles, ['customer', 'vendor'])
    assert.equal(user.vendor.status, 'onboarding')
    response.assertSession('activeRole', 'vendor')

    const reloaded = await User.findOrFail(customer.user.id)
    // No password set or changed for an existing account.
    assert.equal(reloaded.password, passwordBefore)
    assert.isNotNull(reloaded.emailVerifiedAt)
    const invitation = await Invitation.findByOrFail('email', customer.user.email)
    assert.equal(invitation.acceptedUserId, customer.user.id)
  })

  test('accepting for an existing account needs a session as that account', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const customer = await signupAs(client, 'customer')
    const someoneElse = await signupAs(client, 'customer')
    const link = await inviteVendor(client, admin.session, customer.user.email)
    const { acceptUrl } = await acceptUrlFor(client, link)

    const signedOut = await client
      .post(acceptUrl)
      .json({ password: 'hijack-attempt', passwordConfirmation: 'hijack-attempt' })
    signedOut.assertStatus(401)
    assert.equal((signedOut.body() as any).code, 'sign_in_required')

    const wrongUser = await client.post(acceptUrl).withSession(someoneElse.session).json({})
    wrongUser.assertStatus(403)

    assert.lengthOf(await Vendor.all(), 0)
    const user = await User.findOrFail(customer.user.id)
    assert.isFalse(await hash.verify(user.password, 'hijack-attempt'))
  })

  test('a suspended account cannot accept', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const customer = await signupAs(client, 'customer')
    const link = await inviteVendor(client, admin.session, customer.user.email)
    const { acceptUrl } = await acceptUrlFor(client, link)
    customer.user.merge({ suspendedAt: DateTime.now(), suspensionReason: 'x' })
    await customer.user.save()

    const response = await client.post(acceptUrl).withSession(customer.session).json({})

    response.assertStatus(403)
    assert.equal((response.body() as any).code, 'account_suspended')
    assert.lengthOf(await Vendor.all(), 0)
  })

  test('an admin invite attaches an admins row, reactivating a revoked one', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const customer = await signupAs(client, 'customer')
    const revoked = await Admin.create({
      uuid: string.uuid(),
      userId: customer.user.id,
      revokedAt: DateTime.now(),
    })

    await client
      .get('/v1/admin/vendors')
      .withSession(customer.session)
      .then((response: any) => response.assertStatus(403))

    const link = await inviteAdmin(client, admin.session, customer.user.email)
    const { acceptUrl } = await acceptUrlFor(client, link)
    const accepted = await client.post(acceptUrl).withSession(customer.session).json({})
    accepted.assertStatus(200)

    await revoked.refresh()
    assert.isNull(revoked.revokedAt)
    assert.lengthOf(await Admin.query().where('userId', customer.user.id), 1)
    await client
      .get('/v1/admin/vendors')
      .withSession(customer.session)
      .then((response: any) => response.assertStatus(200))
  })

  test('an account that already has the record is refused', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    const customer = await signupAs(client, 'customer')
    await Vendor.create({ uuid: string.uuid(), userId: customer.user.id })

    const vendorInvite = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: customer.user.email, role: 'vendor' })
    vendorInvite.assertStatus(409)

    const adminInvite = await client
      .post('/v1/admin/invitations')
      .withSession(admin.session)
      .json({ email: admin.user.email, role: 'admin' })
    adminInvite.assertStatus(409)

    assert.lengthOf(await Invitation.all(), 0)
  })
})

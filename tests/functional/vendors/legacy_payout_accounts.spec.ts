import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import mail from '@adonisjs/mail/services/main'
import env from '#start/env'
import AuditEvent from '#models/audit_event'
import LegacyPayoutAccount from '#models/legacy_payout_account'
import User from '#models/user'
import Vendor from '#models/vendor'
import {
  assertLegacyPayoutImportDone,
  importLegacyPayoutAccounts,
  LegacyPayoutImportAlreadyRunError,
  type LegacyPayoutRow,
} from '#services/legacy_payout_account_service'
import { fakePaypalIdentityClient } from '#services/paypal_identity_service'
import { fakeStripeConnectClient } from '#services/stripe_connect_service'
import { makePayoutReady } from '#tests/helpers/payouts'
import { acceptInviteLink, inviteVendor, signupAs, withRole } from '#tests/helpers/vendors'

function row(attributes: Partial<LegacyPayoutRow> & { makerEmail: string }): LegacyPayoutRow {
  return { stripeAccountId: null, paypalEmail: null, primaryMethod: null, ...attributes }
}

/** Invites `email` as a vendor and accepts it; returns the vendor and a vendor session. */
async function inviteAndAccept(client: any, email: string) {
  const admin = await signupAs(client, 'admin')
  const link = await inviteVendor(client, admin.session, email)
  const show = await client.get(link)
  const accepted = await acceptInviteLink(client, link)
  accepted.assertStatus(200)
  const user = await User.findByOrFail('email', email)
  const vendor = await Vendor.findByOrFail('userId', user.id)
  return { admin, show, vendor, session: withRole(accepted.session(), 'vendor') }
}

async function onboarding(client: any, session: any) {
  const response = await client.get('/v1/vendor/onboarding').withSession(session)
  response.assertStatus(200)
  const data = (response.body() as any).data
  return {
    data,
    payoutItem: data.checklist.find((entry: any) => entry.key === 'payout_method'),
  }
}

test.group('Vendors | legacy payout accounts', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    fakeStripeConnectClient.reset()
    fakePaypalIdentityClient.reset()
    mail.fake()
    return async () => {
      mail.restore()
      env.set('LEGACY_PAYOUT_IMPORT_REQUIRED', '' as any)
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('the import confirms Stripe accounts with Stripe and skips what it cannot trust', async ({
    assert,
  }) => {
    fakeStripeConnectClient.addExistingAccount('acct_custom', { type: 'custom' })
    fakeStripeConnectClient.addExistingAccount('acct_express', {
      type: 'express',
      payoutsEnabled: false,
    })
    fakeStripeConnectClient.addExistingAccount('acct_no_transfers', { hasTransfers: false })

    const summary = await importLegacyPayoutAccounts([
      row({
        makerEmail: ' Shop@Example.com ',
        stripeAccountId: 'acct_custom',
        primaryMethod: 'stripe',
      }),
      row({
        makerEmail: 'both@example.com',
        stripeAccountId: 'acct_express',
        paypalEmail: 'pay@example.com',
      }),
      // Not on our platform: the Stripe part is dropped, PayPal still imports.
      row({
        makerEmail: 'elsewhere@example.com',
        stripeAccountId: 'acct_unknown',
        paypalEmail: 'pp@example.com',
      }),
      // Nothing usable left.
      row({ makerEmail: 'notransfers@example.com', stripeAccountId: 'acct_no_transfers' }),
      row({ makerEmail: 'shop@example.com', paypalEmail: 'dup@example.com' }),
      row({ makerEmail: 'reused@example.com', stripeAccountId: 'acct_custom' }),
      row({ makerEmail: 'not an email', paypalEmail: 'x@example.com' }),
      row({ makerEmail: 'badpaypal@example.com', paypalEmail: 'nope' }),
    ])

    assert.equal(summary.rows, 8)
    assert.equal(summary.imported, 3)
    assert.sameMembers(
      summary.skipped.map((skipped) => skipped.row),
      [4, 5, 6, 7, 8]
    )
    assert.sameMembers(
      summary.dropped.map((dropped) => `${dropped.row}:${dropped.part}`),
      ['3:stripe', '4:stripe', '8:paypal']
    )

    const shop = await LegacyPayoutAccount.findByOrFail('email', 'shop@example.com')
    assert.equal(shop.stripeAccountType, 'custom')
    assert.equal(shop.stripeCountry, 'US')
    assert.isTrue(shop.stripePayoutsEnabled)
    assert.isNotNull(shop.stripeVerifiedAt)
    assert.equal(shop.primaryMethod, 'stripe')

    const elsewhere = await LegacyPayoutAccount.findByOrFail('email', 'elsewhere@example.com')
    assert.isNull(elsewhere.stripeAccountId)
    assert.equal(elsewhere.paypalEmail, 'pp@example.com')

    // Runs once.
    await assert.rejects(
      () =>
        importLegacyPayoutAccounts([row({ makerEmail: 'new@example.com', paypalEmail: 'a@b.co' })]),
      LegacyPayoutImportAlreadyRunError as any
    )
  })

  test('accepting the invitation links a Stripe account from the legacy app', async ({
    client,
    assert,
  }) => {
    fakeStripeConnectClient.addExistingAccount('acct_legacy', { type: 'custom' })
    await importLegacyPayoutAccounts([
      row({
        makerEmail: 'shop@example.com',
        stripeAccountId: 'acct_legacy',
        primaryMethod: 'stripe',
      }),
    ])

    const { show, vendor, session, admin } = await inviteAndAccept(client, 'shop@example.com')
    assert.isTrue((show.body() as any).data.payoutAccountOnFile)

    await vendor.refresh()
    assert.equal(vendor.stripeAccountId, 'acct_legacy')
    assert.equal(vendor.stripeAccountCountry, 'US')
    assert.equal(vendor.payoutProvider, 'stripe')
    assert.isTrue(Boolean(vendor.stripePayoutsEnabled))

    const { data, payoutItem } = await onboarding(client, session)
    assert.isTrue(payoutItem.complete)
    assert.deepEqual(data.legacyPayout, {
      stripeLinked: true,
      paypalEmailHint: null,
      paypalConfirmed: false,
      primaryMethod: 'stripe',
    })
    assert.notInclude(JSON.stringify(data), 'acct_legacy')

    const legacy = await LegacyPayoutAccount.findByOrFail('email', 'shop@example.com')
    assert.equal(legacy.vendorId, vendor.id)
    assert.isNotNull(legacy.claimedAt)
    const audit = await AuditEvent.query()
      .where('entityType', 'vendor')
      .where('entityId', vendor.id)
      .firstOrFail()
    assert.equal(audit.payload.action, 'payout_account_linked')
    assert.equal(audit.payload.source, 'legacy_import')

    const adminView = await client
      .get(`/v1/admin/vendors/${vendor.uuid}`)
      .withSession(admin.session)
    assert.deepEqual((adminView.body() as any).data.payout.accountOnFile, {
      stripe: true,
      paypal: false,
    })
  })

  test('a Stripe account that needs more details asks the vendor to finish with Stripe', async ({
    client,
    assert,
  }) => {
    fakeStripeConnectClient.addExistingAccount('acct_legacy', { payoutsEnabled: false })
    await importLegacyPayoutAccounts([
      row({ makerEmail: 'shop@example.com', stripeAccountId: 'acct_legacy' }),
    ])
    const { session, vendor } = await inviteAndAccept(client, 'shop@example.com')

    const { payoutItem } = await onboarding(client, session)
    assert.isFalse(payoutItem.complete)
    assert.include(payoutItem.detail, 'Finish your details with Stripe')

    // The existing button reuses the linked account rather than making one.
    await vendor.related('addresses').create({
      uuid: crypto.randomUUID(),
      ownerType: 'vendor',
      recipientName: 'Shop',
      line1: '1 Main St',
      city: 'Springfield',
      postalCode: '12345',
      country: 'US',
      isDefault: true,
    })
    const response = await client
      .post('/v1/vendor/payout-method/stripe/onboarding')
      .withSession(session)
    response.assertStatus(200)
    assert.include((response.body() as any).data.url, 'acct_legacy')
    await vendor.refresh()
    assert.equal(vendor.stripeAccountId, 'acct_legacy')
  })

  test('a PayPal vendor is shown a hint and confirms by signing in with PayPal', async ({
    client,
    assert,
  }) => {
    fakeStripeConnectClient.addExistingAccount('acct_legacy')
    await importLegacyPayoutAccounts([
      row({
        makerEmail: 'shop@example.com',
        stripeAccountId: 'acct_legacy',
        paypalEmail: 'Shop.Pay@Example.com',
        primaryMethod: 'paypal',
      }),
    ])
    const { session, vendor } = await inviteAndAccept(client, 'shop@example.com')

    // Stripe is attached, but nothing is chosen until they confirm PayPal or pick Stripe.
    await vendor.refresh()
    assert.equal(vendor.stripeAccountId, 'acct_legacy')
    assert.isNull(vendor.payoutProvider)
    assert.isNull(vendor.paypalPayerId)

    const before = await onboarding(client, session)
    assert.isFalse(before.payoutItem.complete)
    assert.equal(
      before.payoutItem.detail,
      'You were paid through PayPal at S•••@Example.com. Sign in with PayPal to keep using it'
    )
    assert.equal(before.data.legacyPayout.paypalEmailHint, 'S•••@Example.com')
    assert.notInclude(JSON.stringify(before.data), 'Shop.Pay')

    fakePaypalIdentityClient.nextIdentity = {
      payerId: 'PAYER123',
      email: 'shop.pay@example.com',
      verifiedAccount: true,
    }
    const connect = await client
      .post('/v1/vendor/payout-method/paypal/connect')
      .withSession(session)
    const state = new URL((connect.body() as any).data.url).searchParams.get('state')!
    const callback = await client
      .post('/v1/vendor/payout-method/paypal/callback')
      .withSession(session)
      .json({ code: 'fake-code', state })
    callback.assertStatus(200)

    const after = await onboarding(client, session)
    assert.isTrue(after.payoutItem.complete)
    assert.isTrue(after.data.legacyPayout.paypalConfirmed)
  })

  test('a different PayPal account still connects, without confirming the legacy one', async ({
    client,
    assert,
  }) => {
    await importLegacyPayoutAccounts([
      row({
        makerEmail: 'shop@example.com',
        paypalEmail: 'old@example.com',
        primaryMethod: 'paypal',
      }),
    ])
    const { session, vendor } = await inviteAndAccept(client, 'shop@example.com')

    const connect = await client
      .post('/v1/vendor/payout-method/paypal/connect')
      .withSession(session)
    const state = new URL((connect.body() as any).data.url).searchParams.get('state')!
    const callback = await client
      .post('/v1/vendor/payout-method/paypal/callback')
      .withSession(session)
      .json({ code: 'fake-code', state })
    callback.assertStatus(200)

    await vendor.refresh()
    // Paid to the verified payer id, never the legacy address.
    assert.equal(vendor.paypalPayerId, 'FAKEPAYER1')
    const legacy = await LegacyPayoutAccount.findByOrFail('email', 'shop@example.com')
    assert.isNull(legacy.paypalConfirmedAt)
    const mismatch = await AuditEvent.query()
      .where('entityId', vendor.id)
      .whereRaw("payload like '%legacy_paypal_mismatch%'")
      .first()
    assert.isNotNull(mismatch)
  })

  test('admins see who has payout details on file before inviting', async ({ client, assert }) => {
    await importLegacyPayoutAccounts([
      row({ makerEmail: 'shop@example.com', paypalEmail: 'pay@example.com' }),
    ])
    const admin = await signupAs(client, 'admin')
    await inviteVendor(client, admin.session, 'shop@example.com')
    await inviteVendor(client, admin.session, 'new@example.com')

    const response = await client.get('/v1/admin/invitations').withSession(admin.session)
    const byEmail = Object.fromEntries(
      (response.body() as any).data.map((invitation: any) => [
        invitation.email,
        invitation.payoutAccountOnFile,
      ])
    )
    assert.deepEqual(byEmail['shop@example.com'], { stripe: false, paypal: true })
    assert.isNull(byEmail['new@example.com'])
  })

  test('an admin links details for a vendor who used a different email', async ({
    client,
    assert,
  }) => {
    fakeStripeConnectClient.addExistingAccount('acct_legacy')
    await importLegacyPayoutAccounts([
      row({
        makerEmail: 'old@example.com',
        stripeAccountId: 'acct_legacy',
        primaryMethod: 'stripe',
      }),
    ])
    const { admin, vendor } = await inviteAndAccept(client, 'new@example.com')
    await vendor.refresh()
    assert.isNull(vendor.stripeAccountId)

    const missing = await client
      .post(`/v1/admin/vendors/${vendor.uuid}/legacy-payout-account`)
      .withSession(admin.session)
      .json({ email: 'nobody@example.com' })
    missing.assertStatus(404)

    const linked = await client
      .post(`/v1/admin/vendors/${vendor.uuid}/legacy-payout-account`)
      .withSession(admin.session)
      .json({ email: 'OLD@example.com' })
    linked.assertStatus(200)
    assert.deepEqual((linked.body() as any).data.payout.accountOnFile, {
      stripe: true,
      paypal: false,
    })
    await vendor.refresh()
    assert.equal(vendor.stripeAccountId, 'acct_legacy')
    const audit = await AuditEvent.query()
      .where('entityId', vendor.id)
      .whereRaw("payload like '%payout_account_linked%'")
      .firstOrFail()
    assert.equal(audit.payload.source, 'admin')
    assert.equal(audit.userId, admin.user.id)

    const again = await client
      .post(`/v1/admin/vendors/${vendor.uuid}/legacy-payout-account`)
      .withSession(admin.session)
      .json({ email: 'old@example.com' })
    again.assertStatus(409)
  })

  test('an admin cannot link details over an existing payout account', async ({
    client,
    assert,
  }) => {
    await importLegacyPayoutAccounts([
      row({ makerEmail: 'old@example.com', paypalEmail: 'pay@example.com' }),
    ])
    const { admin, vendor } = await inviteAndAccept(client, 'new@example.com')
    await makePayoutReady(vendor, 'paypal')

    const response = await client
      .post(`/v1/admin/vendors/${vendor.uuid}/legacy-payout-account`)
      .withSession(admin.session)
      .json({ email: 'old@example.com' })
    response.assertStatus(409)
    const legacy = await LegacyPayoutAccount.findByOrFail('email', 'old@example.com')
    assert.isNull(legacy.vendorId)
  })

  test('the startup check needs the import where it is required', async ({ assert }) => {
    // Not required outside production by default.
    await assertLegacyPayoutImportDone()

    env.set('LEGACY_PAYOUT_IMPORT_REQUIRED', true as any)
    await assert.rejects(() => assertLegacyPayoutImportDone(), /legacy payout import hasn't run/)

    await importLegacyPayoutAccounts([
      row({ makerEmail: 'shop@example.com', paypalEmail: 'pay@example.com' }),
    ])
    await assertLegacyPayoutImportDone()

    env.set('LEGACY_PAYOUT_IMPORT_REQUIRED', false as any)
    await LegacyPayoutAccount.query().delete()
    await assertLegacyPayoutImportDone()
  })
})

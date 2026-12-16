import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import User from '#models/user'
import Vendor from '#models/vendor'
import VendorTaxDocument from '#models/vendor_tax_document'
import VendorTechnologyCapability from '#models/vendor_technology_capability'
import Address from '#models/address'
import { createAddress } from '#services/address_service'
import { DateTime } from 'luxon'
import env from '#start/env'
import {
  currentAgreementEffectiveAt,
  hasCurrentAgreement,
} from '#services/vendor_onboarding_service'
import {
  acceptInviteLink,
  completeVendorChecklist,
  inviteVendor,
  signupAs,
  expectStatus,
} from '#tests/helpers/vendors'

const AGREEMENT_VERSION = '2026-09-01' // .env.test VENDOR_AGREEMENT_VERSION

/** A freshly invited-and-accepted vendor, logged in. */
async function newVendor(client: any) {
  const admin = await signupAs(client, 'admin')
  const link = await inviteVendor(client, admin.session, 'vendor@example.com')
  const accepted = await acceptInviteLink(client, link)
  accepted.assertStatus(200)
  const user = await User.findByOrFail('email', 'vendor@example.com')
  const vendor = await Vendor.findByOrFail('userId', user.id)
  return { session: accepted.session(), vendor, admin }
}

/** Gives the vendor a default business address in `country`. */
async function addBusinessAddress(vendor: Vendor, country = 'US') {
  return createAddress({
    ownerType: 'vendor',
    vendorId: vendor.id,
    recipientName: 'Acme Print',
    line1: '1 Main St',
    city: country === 'US' ? 'Oakland' : 'Berlin',
    state: country === 'US' ? 'CA' : null,
    postalCode: country === 'US' ? '94600' : '10115',
    country,
    isDefault: true,
  })
}

function uploadTax(client: any, session: any, taxClassification: string, formType: string) {
  return client
    .put('/v1/vendor/onboarding/tax')
    .withSession(session)
    .fields({ taxClassification, formType })
    .file('file', PDF, { filename: `${formType}.pdf`, contentType: 'application/pdf' })
}

function checklistItem(body: any, key: string) {
  return body.data.checklist.find((entry: { key: string }) => entry.key === key)
}

const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'
)

test.group('Vendors | onboarding', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    return async () => {
      drive.restore('s3')
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('a new vendor starts with every checklist item incomplete', async ({ client, assert }) => {
    const { session } = await newVendor(client)

    const response = await client.get('/v1/vendor/onboarding').withSession(session)

    response.assertStatus(200)
    const data = (response.body() as any).data
    assert.equal(data.status, 'onboarding')
    assert.isFalse(data.onboardingComplete)
    assert.equal(data.agreement.currentVersion, AGREEMENT_VERSION)
    assert.deepEqual(
      data.checklist.map((entry: { key: string }) => entry.key),
      ['profile', 'address', 'capabilities', 'agreement', 'tax', 'payout_method']
    )
    for (const entry of data.checklist) {
      assert.isFalse(entry.complete, entry.key)
      assert.isString(entry.detail)
    }
  })

  test('non-vendors are refused', async ({ client }) => {
    const customer = await signupAs(client, 'customer')
    await expectStatus(client.get('/v1/vendor/onboarding').withSession(customer.session), 403)
  })

  test('profile needs both a display name and a legal name', async ({ client, assert }) => {
    const { session } = await newVendor(client)

    const partial = await client
      .patch('/v1/vendor/onboarding/profile')
      .withSession(session)
      .json({ displayName: 'Acme Print' })
    partial.assertStatus(200)
    assert.isFalse(checklistItem(partial.body() as any, 'profile').complete)

    const full = await client
      .patch('/v1/vendor/onboarding/profile')
      .withSession(session)
      .json({ legalName: 'Acme Print LLC', phone: '555-0100' })
    full.assertStatus(200)
    assert.isTrue(checklistItem(full.body() as any, 'profile').complete)
    assert.equal((full.body() as any).data.displayName, 'Acme Print')
    assert.equal((full.body() as any).data.phone, '555-0100')
  })

  test('the address item needs a default vendor address', async ({ client, assert }) => {
    const { session } = await newVendor(client)
    const address = {
      recipientName: 'Acme',
      line1: '1 Main St',
      city: 'Oakland',
      state: 'CA',
      postalCode: '94600',
      country: 'US',
    }

    await client.post('/v1/vendor/addresses').withSession(session).json(address)
    let onboarding = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.isFalse(checklistItem(onboarding.body() as any, 'address').complete)

    await client
      .post('/v1/vendor/addresses')
      .withSession(session)
      .json({ ...address, isDefault: true })
    onboarding = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.isTrue(checklistItem(onboarding.body() as any, 'address').complete)
  })

  test('capabilities are requested, re-requested after rejection, and removable', async ({
    client,
    assert,
  }) => {
    const { session, vendor, admin } = await newVendor(client)

    const set = await client
      .put('/v1/vendor/onboarding/capabilities')
      .withSession(session)
      .json({ technologies: ['fdm', 'sla'] })
    set.assertStatus(200)
    assert.deepEqual(
      (set.body() as any).data.capabilities.map((c: any) => [c.technology, c.status]),
      [
        ['fdm', 'requested'],
        ['sla', 'requested'],
      ]
    )
    assert.isTrue(checklistItem(set.body() as any, 'capabilities').complete)

    // Admin approves fdm and rejects sla.
    await client
      .patch(`/v1/admin/vendors/${vendor.uuid}/capabilities/fdm`)
      .withSession(admin.session)
      .json({ status: 'approved' })
    await client
      .patch(`/v1/admin/vendors/${vendor.uuid}/capabilities/sla`)
      .withSession(admin.session)
      .json({ status: 'rejected' })

    // Listing sla again re-requests it; approved fdm stays approved.
    const again = await client
      .put('/v1/vendor/onboarding/capabilities')
      .withSession(session)
      .json({ technologies: ['fdm', 'sla'] })
    assert.deepEqual(
      (again.body() as any).data.capabilities.map((c: any) => [c.technology, c.status]),
      [
        ['fdm', 'approved'],
        ['sla', 'requested'],
      ]
    )

    // Leaving one out removes it.
    const dropped = await client
      .put('/v1/vendor/onboarding/capabilities')
      .withSession(session)
      .json({ technologies: ['sla'] })
    assert.deepEqual(
      (dropped.body() as any).data.capabilities.map((c: any) => c.technology),
      ['sla']
    )

    // A vendor can drop printing entirely - then nothing is offered until
    // they list a technology or a service again.
    const none = await client
      .put('/v1/vendor/onboarding/capabilities')
      .withSession(session)
      .json({ technologies: [] })
    none.assertStatus(200)
    assert.lengthOf((none.body() as any).data.capabilities, 0)
    assert.isFalse(checklistItem(none.body() as any, 'capabilities').complete)
  })

  test('a vendor that does not print completes the offering item with a service', async ({
    client,
    assert,
  }) => {
    const { session, vendor, admin } = await newVendor(client)
    const listed = await client
      .put('/v1/vendor/profile/services')
      .withSession(session)
      .json({ services: [{ service: 'design', rate: '85.00' }] })
    listed.assertStatus(200)
    assert.deepEqual(
      (listed.body() as any).data.services.map((s: any) => [s.service, s.status]),
      [['design', 'requested']]
    )

    const onboarding = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.isTrue(checklistItem(onboarding.body() as any, 'capabilities').complete)
    assert.deepEqual(
      (onboarding.body() as any).data.services.map((s: any) => [s.service, s.status]),
      [['design', 'requested']]
    )

    // A rejected service no longer counts, and listing it again re-requests it.
    await expectStatus(
      client
        .patch(`/v1/admin/vendors/${vendor.uuid}/services/design/review`)
        .withSession(admin.session)
        .json({ status: 'rejected' }),
      200
    )
    const rejected = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.isFalse(checklistItem(rejected.body() as any, 'capabilities').complete)

    const again = await client
      .put('/v1/vendor/profile/services')
      .withSession(session)
      .json({ services: [{ service: 'design', rate: '90.00' }] })
    assert.deepEqual(
      (again.body() as any).data.services.map((s: any) => [s.service, s.status]),
      [['design', 'requested']]
    )

    // An approved service stays approved when the vendor edits its rate.
    await expectStatus(
      client
        .patch(`/v1/admin/vendors/${vendor.uuid}/services/design/review`)
        .withSession(admin.session)
        .json({ status: 'approved' }),
      200
    )
    const edited = await client
      .put('/v1/vendor/profile/services')
      .withSession(session)
      .json({ services: [{ service: 'design', rate: '95.00' }] })
    assert.deepEqual(
      (edited.body() as any).data.services.map((s: any) => [s.service, s.status]),
      [['design', 'approved']]
    )

    // A service the vendor switched off doesn't count.
    const off = await client
      .put('/v1/vendor/profile/services')
      .withSession(session)
      .json({ services: [] })
    off.assertStatus(200)
    const nothing = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.isFalse(checklistItem(nothing.body() as any, 'capabilities').complete)
  })

  test('only the current agreement version can be accepted', async ({ client, assert }) => {
    const { session } = await newVendor(client)

    const stale = await client
      .post('/v1/vendor/onboarding/agreement')
      .withSession(session)
      .json({ version: '2020-01-01' })
    stale.assertStatus(422)

    const current = await client
      .post('/v1/vendor/onboarding/agreement')
      .withSession(session)
      .json({ version: AGREEMENT_VERSION })
    current.assertStatus(200)
    assert.isTrue(checklistItem(current.body() as any, 'agreement').complete)
    assert.equal((current.body() as any).data.agreement.acceptedVersion, AGREEMENT_VERSION)
    assert.isNotNull((current.body() as any).data.agreement.acceptedAt)
  })

  test('the agreement IP is the one the trusted proxy saw, not a client-forged entry', async ({
    client,
    assert,
  }) => {
    const { session, vendor } = await newVendor(client)

    // The test client connects over loopback, which is trusted like the ALB:
    // proxy-addr skips it and takes the rightmost untrusted entry - the
    // client IP the proxy appended - never the leftmost, client-supplied one.
    await client
      .post('/v1/vendor/onboarding/agreement')
      .withSession(session)
      .header('X-Forwarded-For', '6.6.6.6, 203.0.113.9')
      .json({ version: AGREEMENT_VERSION })
      .then((response: any) => response.assertStatus(200))

    await vendor.refresh()
    assert.equal(vendor.agreementAcceptedIp, '203.0.113.9')
  })

  test('a bumped agreement version marks the agreement incomplete again', async ({
    client,
    assert,
  }) => {
    const { session, vendor } = await newVendor(client)
    vendor.agreementVersion = '2025-01-01'
    await vendor.save()

    const response = await client.get('/v1/vendor/onboarding').withSession(session)

    const agreement = checklistItem(response.body() as any, 'agreement')
    assert.isFalse(agreement.complete)
    assert.include(agreement.detail, 'updated')
  })

  test('the agreement can be accepted before its effective date', async ({
    client,
    assert,
    cleanup,
  }) => {
    env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', '2099-01-01')
    cleanup(() => env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', ''))
    const { session, vendor } = await newVendor(client)

    const before = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.equal((before.body() as any).data.agreement.effectiveAt, '2099-01-01T00:00:00.000Z')
    // New vendors sign the upcoming version straight away.
    assert.isFalse(checklistItem(before.body() as any, 'agreement').complete)

    const accepted = await client
      .post('/v1/vendor/onboarding/agreement')
      .withSession(session)
      .json({ version: AGREEMENT_VERSION })
    accepted.assertStatus(200)
    assert.isTrue(checklistItem(accepted.body() as any, 'agreement').complete)
    await vendor.refresh()
    assert.equal(vendor.agreementVersion, AGREEMENT_VERSION)
  })

  test('a new version only gates orders and quotes from its effective date', async ({
    client,
    assert,
    cleanup,
  }) => {
    cleanup(() => env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', ''))
    const { session, vendor } = await newVendor(client)
    vendor.agreementVersion = '2025-01-01'
    await vendor.save()
    const never = new Vendor()
    never.agreementVersion = null

    // No date set: in effect at once.
    assert.isNull(currentAgreementEffectiveAt())
    assert.isFalse(hasCurrentAgreement(vendor))

    env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', '2099-01-01')
    // Before the date, an earlier version still counts - but no version never does.
    assert.isTrue(hasCurrentAgreement(vendor))
    assert.isFalse(hasCurrentAgreement(never))
    assert.isFalse(hasCurrentAgreement(vendor, DateTime.fromISO('2099-01-01T00:00:00Z')))

    // The checklist still shows the update as due.
    const response = await client.get('/v1/vendor/onboarding').withSession(session)
    const agreement = checklistItem(response.body() as any, 'agreement')
    assert.isFalse(agreement.complete)
    assert.include(agreement.detail, 'updated')

    env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', '2020-01-01')
    assert.isFalse(hasCurrentAgreement(vendor))

    vendor.agreementVersion = AGREEMENT_VERSION
    assert.isTrue(hasCurrentAgreement(vendor))
  })

  test('an invalid effective date is never read as "now"', async ({ assert, cleanup }) => {
    cleanup(() => env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', ''))
    env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', 'next tuesday')
    assert.throws(() => currentAgreementEffectiveAt(), /not a valid ISO date/)
  })

  test('uploads a tax form to the private disk as a new current document', async ({
    client,
    assert,
  }) => {
    const disk = drive.fake('s3')
    const { session, vendor } = await newVendor(client)
    await addBusinessAddress(vendor)

    const response = await client
      .put('/v1/vendor/onboarding/tax')
      .withSession(session)
      .fields({ taxClassification: 'llc', formType: 'w9' })
      .file('file', PDF, { filename: 'w9.pdf', contentType: 'application/pdf' })

    response.assertStatus(200)
    const data = (response.body() as any).data
    assert.equal(data.taxClassification, 'llc')
    assert.equal(data.taxDocument.formType, 'w9')
    assert.equal(data.taxDocument.status, 'uploaded')
    assert.equal(data.taxDocument.originalName, 'w9.pdf')
    assert.notProperty(data.taxDocument, 'storageKey')
    assert.isTrue(checklistItem(response.body() as any, 'tax').complete)

    const document = await VendorTaxDocument.findByOrFail('uuid', data.taxDocument.uuid)
    assert.equal(document.vendorId, vendor.id)
    // Its own folder per vendor, never under the project files prefix.
    assert.equal(document.storageKey, `tax-forms/${vendor.uuid}/${document.uuid}.pdf`)
    disk.assertExists(document.storageKey)
  })

  test('a tax form needs a business address first', async ({ client, assert }) => {
    const { session } = await newVendor(client)

    const response = await uploadTax(client, session, 'llc', 'w9')

    response.assertStatus(422)
    assert.equal((response.body() as any).code, 'address_required')
    assert.isNull(await VendorTaxDocument.first())

    const onboarding = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.include(checklistItem(onboarding.body() as any, 'tax').detail, 'business address')
  })

  test('a US business uploads a W-9 with a US classification', async ({ client, assert }) => {
    const { session, vendor } = await newVendor(client)
    await addBusinessAddress(vendor, 'US')

    const before = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.equal(checklistItem(before.body() as any, 'tax').detail, 'Upload your W-9 tax form')

    for (const [classification, form] of [
      ['foreign_individual', 'w8ben'],
      ['foreign_entity', 'w8bene'],
      ['foreign_individual', 'w9'],
      ['llc', 'w8ben'],
    ]) {
      const refused = await uploadTax(client, session, classification, form)
      refused.assertStatus(422)
      assert.equal((refused.body() as any).code, 'tax_form_mismatch', `${classification}/${form}`)
      assert.include((refused.body() as any).error, 'W-9')
    }

    for (const classification of [
      'individual',
      'sole_prop',
      'c_corp',
      's_corp',
      'partnership',
      'llc',
    ]) {
      const accepted = await uploadTax(client, session, classification, 'w9')
      accepted.assertStatus(200)
      assert.isTrue(checklistItem(accepted.body() as any, 'tax').complete, classification)
    }
  })

  test('a non-US business uploads a W-8BEN or W-8BEN-E', async ({ client, assert }) => {
    const { session, vendor } = await newVendor(client)
    await addBusinessAddress(vendor, 'DE')

    const before = await client.get('/v1/vendor/onboarding').withSession(session)
    assert.equal(
      checklistItem(before.body() as any, 'tax').detail,
      'Upload your W-8BEN or W-8BEN-E tax form'
    )

    for (const [classification, form] of [
      ['llc', 'w9'],
      ['foreign_individual', 'w9'],
      ['foreign_individual', 'w8bene'],
      ['foreign_entity', 'w8ben'],
      ['llc', 'w8ben'],
    ]) {
      const refused = await uploadTax(client, session, classification, form)
      refused.assertStatus(422)
      assert.equal((refused.body() as any).code, 'tax_form_mismatch', `${classification}/${form}`)
      assert.include((refused.body() as any).error, 'W-8BEN')
    }

    for (const [classification, form] of [
      ['foreign_individual', 'w8ben'],
      ['foreign_entity', 'w8bene'],
    ]) {
      const accepted = await uploadTax(client, session, classification, form)
      accepted.assertStatus(200)
      assert.isTrue(checklistItem(accepted.body() as any, 'tax').complete, form)
    }
  })

  test('moving the business to another country reopens the tax step', async ({
    client,
    assert,
  }) => {
    const { session, vendor } = await newVendor(client)
    const address = await addBusinessAddress(vendor, 'US')
    const uploaded = await uploadTax(client, session, 'llc', 'w9')
    uploaded.assertStatus(200)

    await Address.query().where('id', address.id).update({ country: 'CA' })

    const response = await client.get('/v1/vendor/onboarding').withSession(session)
    const tax = checklistItem(response.body() as any, 'tax')
    assert.isFalse(tax.complete)
    assert.equal(tax.detail, 'Your business address is in CA - upload a W-8BEN or W-8BEN-E instead')
  })

  test('only PDFs are accepted as tax forms', async ({ client }) => {
    const { session, vendor } = await newVendor(client)
    await addBusinessAddress(vendor)

    const response = await client
      .put('/v1/vendor/onboarding/tax')
      .withSession(session)
      .fields({ taxClassification: 'llc', formType: 'w9' })
      .file('file', Buffer.from('not a pdf'), { filename: 'w9.txt', contentType: 'text/plain' })

    response.assertStatus(422)
  })

  test('submitting needs a complete checklist and moves the vendor to review', async ({
    client,
    assert,
  }) => {
    const { session, vendor } = await newVendor(client)

    const early = await client.post('/v1/vendor/onboarding/submit').withSession(session)
    early.assertStatus(422)
    assert.lengthOf((early.body() as any).checklist, 6)

    await completeVendorChecklist(vendor)

    const submitted = await client.post('/v1/vendor/onboarding/submit').withSession(session)
    submitted.assertStatus(200)
    assert.equal((submitted.body() as any).data.status, 'pending_review')
    assert.isNotNull((submitted.body() as any).data.submittedAt)
    assert.isTrue((submitted.body() as any).data.onboardingComplete)
    await expectStatus(client.post('/v1/vendor/onboarding/submit').withSession(session), 409)
  })

  test('the profile payload tells the frontend where to send the vendor', async ({
    client,
    assert,
  }) => {
    const { session, vendor } = await newVendor(client)

    let profile = await client.get('/v1/account/profile').withSession(session)
    profile.assertStatus(200)
    assert.deepEqual((profile.body() as any).data.vendor, {
      uuid: vendor.uuid,
      status: 'onboarding',
      onboardingComplete: false,
    })

    await completeVendorChecklist(vendor)
    await client.post('/v1/vendor/onboarding/submit').withSession(session)

    profile = await client.get('/v1/account/profile').withSession(session)
    assert.deepEqual((profile.body() as any).data.vendor, {
      uuid: vendor.uuid,
      status: 'pending_review',
      onboardingComplete: true,
    })

    // Non-vendors get null.
    const customer = await signupAs(client, 'customer')
    const customerProfile = await client.get('/v1/account/profile').withSession(customer.session)
    assert.isNull((customerProfile.body() as any).data.vendor)
  })

  test('a suspended vendor cannot change their profile or capabilities', async ({ client }) => {
    const { session, vendor } = await newVendor(client)
    vendor.status = 'suspended'
    await vendor.save()
    await VendorTechnologyCapability.create({
      vendorId: vendor.id,
      technology: 'fdm',
      status: 'approved',
      isPreferred: false,
    })
    await expectStatus(
      client
        .patch('/v1/vendor/onboarding/profile')
        .withSession(session)
        .json({ displayName: 'New Name' }),
      409
    )
    await expectStatus(
      client
        .put('/v1/vendor/onboarding/capabilities')
        .withSession(session)
        .json({ technologies: ['sla'] }),
      409
    )
  })
})

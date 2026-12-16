import string from '@adonisjs/core/helpers/string'
import { DateTime } from 'luxon'
import env from '#start/env'
import Material from '#models/material'
import Admin from '#models/admin'
import User from '#models/user'
import { ACTIVE_ROLE_SESSION_KEY, ADMIN_AUTH_SESSION_KEY } from '#services/identity_service'
import Invitation from '#models/invitation'
import { normalizeEmail, signedShowPath } from '#services/invitation_service'
import type Vendor from '#models/vendor'
import VendorService from '#models/vendor_service'
import VendorTaxDocument from '#models/vendor_tax_document'
import VendorTechnologyCapability from '#models/vendor_technology_capability'
import { createAddress } from '#services/address_service'
import { makePayoutReady, setPayoutRate } from '#tests/helpers/payouts'
import { signupCustomer } from '#tests/helpers/signup'

/**
 * Vendor columns for a vendor that has already been through onboarding - what
 * every spec not about onboarding itself wants. Routing, acceptance and staff
 * project access only count active vendors on the current agreement version
 * (see docs/VENDOR_ONBOARDING.md), so a bare Vendor.create() would be ignored.
 *
 * Capabilities need `status: 'approved'` for the same reason.
 */
export function activeVendorAttributes() {
  return {
    status: 'active' as const,
    agreementVersion: env.get('VENDOR_AGREEMENT_VERSION'),
  }
}

/**
 * Vendor columns for a vendor listed in the public directory - which is also
 * what taking inquiries requires (Vendor#isListed). Spread after
 * activeVendorAttributes().
 */
export function listedVendorAttributes(slug = `vendor-${string.generateRandom(8).toLowerCase()}`) {
  return {
    acceptingInquiries: true,
    profilePublishedAt: DateTime.now(),
    profileSlug: slug.replace(/[^a-z0-9-]/g, 'x'),
    profileModerationStatus: 'approved' as const,
  }
}

/**
 * Gives the vendor an approved printing technology - what reaching other
 * customers' instant-quote projects needs on top of being active
 * (project_grant_service.ts#canReachAnyProject).
 */
export async function approvePrinting(
  vendor: Vendor,
  technology: VendorTechnologyCapability['technology'] = 'fdm'
) {
  return VendorTechnologyCapability.updateOrCreate(
    { vendorId: vendor.id, technology },
    { status: 'approved', isPreferred: false }
  )
}

/** Makes the user an admin - an active `admins` row (identity comes from records). */
export async function makeAdmin(user: User) {
  return Admin.firstOrCreate({ userId: user.id }, { userId: user.id, uuid: string.uuid() })
}

/**
 * The session acting in `role` (identity_service.ts) - what PUT
 * /v1/account/role does. Test sessions are plain values, so this just sets
 * the key; the API still re-checks it against the user's records.
 */
export function withRole(session: Record<string, any>, role: 'customer' | 'vendor') {
  return { ...session, [ACTIVE_ROLE_SESSION_KEY]: role }
}

/**
 * The session as an admin-portal Google sign-in for `user` - what
 * admin_auth_controller.ts#callback records. Admin powers need it on top of
 * an admins row (identity_service.ts#resolveIsAdmin).
 */
export function withAdminAuth(session: Record<string, any>, user: User) {
  return { ...session, [ADMIN_AUTH_SESSION_KEY]: user.id }
}

/**
 * Signs up through the public endpoint (for a session). An admin also gets an
 * admins row, and the session is marked as an admin-portal Google sign-in
 * (withAdminAuth) - without that, the row alone grants nothing.
 */
export async function signupAs(client: any, role: 'admin' | 'customer') {
  const email = `${role}-${string.uuid()}@test.com`
  const response = await signupCustomer(client, {
    firstName: role,
    lastName: 'User',
    email,
    password: 'password123',
  })
  response.assertStatus(200)

  const user = await User.findByOrFail('email', email)
  if (role === 'admin') {
    await makeAdmin(user)
    return { session: withAdminAuth(response.session(), user), user }
  }
  return { session: response.session(), user }
}

/** The signed API path inside an invite page URL (`…?link=<encoded path>`). */
export function inviteLinkPath(inviteUrl: string): string {
  const link = new URL(inviteUrl).searchParams.get('link')
  if (!link) throw new Error(`No link in ${inviteUrl}`)
  return link
}

/**
 * The signed show path for the latest invitation to `email` - what its
 * invitation email links to. Built from the row rather than read from the
 * faked mail, so specs keep their own mail recorders.
 */
export async function invitationLinkFor(email: string) {
  const invitation = await Invitation.query()
    .where('email', normalizeEmail(email))
    .orderBy('id', 'desc')
    .firstOrFail()
  return signedShowPath(invitation)
}

/** Admin invites `email` as a vendor; returns the signed show path. */
export async function inviteVendor(client: any, adminSession: any, email: string) {
  const response = await client
    .post('/v1/admin/invitations')
    .withSession(adminSession)
    .json({ email, role: 'vendor' })
  response.assertStatus(200)
  return invitationLinkFor(email)
}

/** Follows an invite link the way the frontend does: GET it, then POST to its acceptUrl. */
export async function acceptInviteLink(client: any, linkPath: string, password = 'password123') {
  const show = await client.get(linkPath)
  show.assertStatus(200)
  return client
    .post(show.body().data.acceptUrl)
    .json({ fullName: 'Vendor Person', password, passwordConfirmation: password })
}

/**
 * Fills in everything on the vendor's own checklist directly (profile,
 * default address, a requested capability and/or service, current agreement,
 * tax form, payout method) - for specs about what happens after it, not the
 * steps. Pass no technologies and some `services` for a vendor that doesn't
 * print.
 */
export async function completeVendorChecklist(
  vendor: Vendor,
  technologies: VendorTechnologyCapability['technology'][] = ['fdm'],
  services: VendorService['service'][] = []
) {
  vendor.merge({
    displayName: 'Acme Print',
    legalName: 'Acme Print LLC',
    agreementVersion: env.get('VENDOR_AGREEMENT_VERSION'),
    agreementAcceptedAt: DateTime.now(),
    taxClassification: 'llc',
  })
  await vendor.save()

  await createAddress({
    ownerType: 'vendor',
    vendorId: vendor.id,
    recipientName: 'Acme Print',
    line1: '1 Main St',
    city: 'Oakland',
    state: 'CA',
    postalCode: '94600',
    country: 'US',
    isDefault: true,
  })

  for (const technology of technologies) {
    await VendorTechnologyCapability.updateOrCreate(
      { vendorId: vendor.id, technology },
      { status: 'requested', isPreferred: false }
    )
  }
  for (const service of services) {
    await VendorService.updateOrCreate(
      { vendorId: vendor.id, service },
      { status: 'requested', active: true }
    )
  }

  await VendorTaxDocument.create({
    uuid: string.uuid(),
    vendorId: vendor.id,
    formType: 'w9',
    storageKey: `test/vendors/${vendor.uuid}/tax/${string.uuid()}.pdf`,
    originalName: 'w9.pdf',
  })

  await makePayoutReady(vendor)
}

/**
 * Everything on the admin checklist, directly: capabilities and services
 * approved, tax form verified, and a payout rate for every material of an
 * approved technology.
 */
export async function completeAdminChecklist(vendor: Vendor, admin: User) {
  const reviewed = {
    status: 'approved',
    reviewed_at: DateTime.now().toSQL(),
    reviewed_by_id: admin.id,
  }
  await VendorTechnologyCapability.query().where('vendorId', vendor.id).update(reviewed)
  await VendorService.query().where('vendorId', vendor.id).update(reviewed)

  await VendorTaxDocument.query()
    .where('vendorId', vendor.id)
    .whereNull('verifiedAt')
    .whereNull('rejectedAt')
    .update({ verified_at: DateTime.now().toSQL(), verified_by_id: admin.id })

  const capabilities = await VendorTechnologyCapability.query().where('vendorId', vendor.id)
  const technologies = capabilities.map((capability) => capability.technology)
  const materials = await Material.query().whereIn('technology', technologies)
  for (const material of materials) {
    await setPayoutRate(vendor, material, '70.00')
  }
}

/** Awaits a request and asserts its status - `(await request).assertStatus(n)` without the member-on-await. */
export async function expectStatus(request: PromiseLike<any>, status: number) {
  const response = await request
  response.assertStatus(status)
  return response
}

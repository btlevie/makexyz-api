/**
 * Vendor onboarding: the checklists that decide whether a vendor is ready, and
 * every status transition from 'onboarding' through 'active'/'suspended'.
 *
 * This is the single source of truth for readiness - controllers, the user
 * transformer's `onboardingComplete` flag and tests all read it from here
 * rather than re-deriving any piece of it. The full process (states,
 * checklists, endpoints, frontend routing) is documented in
 * docs/VENDOR_ONBOARDING.md - update that in the same change as this file.
 *
 * Gating on the result lives elsewhere, next to what it gates:
 * order_routing_service.ts (routing/fulfillability), order_acceptance_service.ts
 * (acceptance) and project_grant_service.ts (staff project access).
 */
import db from '@adonisjs/lucid/services/db'
import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import storageConfig from '#config/storage'
import env from '#start/env'
import Address from '#models/address'
import AuditEvent from '#models/audit_event'
import Material from '#models/material'
import type Vendor from '#models/vendor'
import VendorPayoutRate from '#models/vendor_payout_rate'
import VendorService from '#models/vendor_service'
import VendorTaxDocument from '#models/vendor_tax_document'
import VendorTechnologyCapability from '#models/vendor_technology_capability'
import type LegacyPayoutAccount from '#models/legacy_payout_account'
import { claimedLegacyPayout, maskEmail } from '#services/legacy_payout_account_service'
import {
  availablePayoutProviders,
  isPayoutMethodReady,
} from '#services/vendor_payout_method_service'
import { moderateDisplayName } from '#services/vendor_profile_service'
import { actingVendor } from '#services/identity_service'

type Technology = VendorTechnologyCapability['technology']
type ServiceName = VendorService['service']
type TaxClassification = NonNullable<Vendor['taxClassification']>
type TaxFormType = VendorTaxDocument['formType']

/** The transition isn't allowed from the vendor's current status. */
export class VendorStatusError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VendorStatusError'
  }
}

/** A transition's checklist isn't complete - carries the checklist(s) so the caller can show what's missing. */
export class ChecklistIncompleteError extends Error {
  constructor(
    message: string,
    readonly checklist: ChecklistItem[],
    readonly adminChecklist?: ChecklistItem[]
  ) {
    super(message)
    this.name = 'ChecklistIncompleteError'
  }
}

/** The vendor tried to accept an agreement version other than the current one. */
export class AgreementVersionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AgreementVersionError'
  }
}

/** An admin tried to review a service the vendor never listed. */
export class ServiceNotRequestedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ServiceNotRequestedError'
  }
}

/** An admin tried to review a capability the vendor never requested. */
export class CapabilityNotRequestedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CapabilityNotRequestedError'
  }
}

/**
 * The tax form can't be accepted for this vendor: no business address yet
 * (`address_required`), or the form/classification doesn't fit the address's
 * country (`tax_form_mismatch`). The message says what to do.
 */
export class TaxFormNotAllowedError extends Error {
  constructor(
    message: string,
    readonly code: 'address_required' | 'tax_form_mismatch'
  ) {
    super(message)
    this.name = 'TaxFormNotAllowedError'
  }
}

/** The vendor has no tax document to act on. */
export class TaxDocumentNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TaxDocumentNotFoundError'
  }
}

/** The current tax document was already verified or rejected. */
export class TaxDocumentAlreadyReviewedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TaxDocumentAlreadyReviewedError'
  }
}

export type ChecklistItem = {
  key: string
  complete: boolean
  /** Why it's incomplete (null when complete) - shown as-is by the frontend. */
  detail: string | null
}

export type OnboardingSnapshot = {
  capabilities: VendorTechnologyCapability[]
  /** Every service row, including ones the vendor switched off. */
  services: VendorService[]
  taxDocument: VendorTaxDocument | null
  /** The default business address's country - decides the tax form and payout providers. */
  businessCountry: string | null
  /** Payout details linked from the legacy app (legacy_payout_account_service.ts). */
  legacyPayout: LegacyPayoutAccount | null
  checklist: ChecklistItem[]
  onboardingComplete: boolean
  /**
   * The public directory profile (docs/plans/manual_quotes.md, section 2).
   * Optional - never part of onboardingComplete - but needed to be listed
   * and to receive inquiries.
   */
  optionalChecklist: ChecklistItem[]
}

/**
 * Resolves the calling user's Vendor record while the session is acting as a
 * vendor (identity_service.ts), or null - no Vendor record, or acting as a
 * customer. The vendor route group is already gated on the vendor role
 * (middleware.role); this is the record lookup, and defence in depth behind
 * it. No policy/ability convention exists yet in this codebase (see
 * CLAUDE.md).
 */
export async function resolveVendor(ctx: HttpContext): Promise<Vendor | null> {
  ctx.auth.getUserOrFail()
  return actingVendor(ctx)
}

/**
 * The vendor agreement version currently published. VENDOR_AGREEMENT_VERSION
 * is required in every environment (start/env.ts), so the app never runs
 * without one. Its text lives in makexyz-app, keyed by this value.
 *
 * Re-acceptance emails for a new version are sent by the NotifyAgreementUpdate
 * job (app/jobs/notify_agreement_update.ts) - no code runs at the moment the
 * version is bumped, since that's an env change.
 */
export function currentAgreementVersion(): string {
  return env.get('VENDOR_AGREEMENT_VERSION')
}

/**
 * When the current version starts gating order acceptance and manual quotes
 * (VENDOR_AGREEMENT_EFFECTIVE_AT, read as UTC), or null for "already in
 * effect". start/env.ts rejects an invalid value at boot; this re-checks so a
 * value set at runtime can't silently mean "now".
 */
export function currentAgreementEffectiveAt(): DateTime | null {
  const value = env.get('VENDOR_AGREEMENT_EFFECTIVE_AT')
  if (!value) return null
  const effectiveAt = DateTime.fromISO(value, { zone: 'utc' })
  if (!effectiveAt.isValid) {
    throw new Error(`VENDOR_AGREEMENT_EFFECTIVE_AT is not a valid ISO date: "${value}"`)
  }
  return effectiveAt
}

/** Whether the current version's effective date has been reached (or there is none). */
export function agreementInEffect(now: DateTime = DateTime.now()): boolean {
  const effectiveAt = currentAgreementEffectiveAt()
  return effectiveAt === null || now >= effectiveAt
}

/**
 * Whether the vendor may accept orders and send manual quotes as far as the
 * agreement goes. They must have accepted the current version - except
 * before its effective date, when a vendor who accepted an earlier version
 * keeps working on it (they can accept the new one early). A vendor who never
 * accepted any version is never covered.
 */
export function hasCurrentAgreement(vendor: Vendor, now: DateTime = DateTime.now()): boolean {
  if (vendor.agreementVersion === currentAgreementVersion()) return true
  return vendor.agreementVersion !== null && !agreementInEffect(now)
}

export async function latestTaxDocument(
  vendorId: number,
  trx?: TransactionClientContract
): Promise<VendorTaxDocument | null> {
  return VendorTaxDocument.query(trx ? { client: trx } : {})
    .where('vendorId', vendorId)
    .orderBy('id', 'desc')
    .first()
}

/** The vendor's default business address - where their business is, for tax and payouts. */
export async function defaultBusinessAddress(
  vendorId: number,
  trx?: TransactionClientContract
): Promise<Address | null> {
  return Address.query(trx ? { client: trx } : {})
    .where('vendorId', vendorId)
    .where('ownerType', 'vendor')
    .where('isDefault', true)
    .first()
}

/** Classifications that go with a W-9 - everything except the two foreign ones. */
const US_TAX_CLASSIFICATIONS: TaxClassification[] = [
  'individual',
  'sole_prop',
  'c_corp',
  's_corp',
  'partnership',
  'llc',
]

/**
 * Whether a tax form fits a business in `country` (ISO 3166-1 alpha-2): a
 * W-9 with a US classification for the US, otherwise a W-8BEN for a foreign
 * individual or a W-8BEN-E for a foreign entity. Without a W-8, IRS
 * presumption rules can treat a non-US payee as a US person (backup
 * withholding) - see docs/plans/vendor_tax_and_agreement.md, section 1.
 */
export function taxFormFits(
  country: string,
  classification: TaxClassification,
  formType: TaxFormType
): boolean {
  if (country.toUpperCase() === 'US') {
    return formType === 'w9' && US_TAX_CLASSIFICATIONS.includes(classification)
  }
  return (
    (formType === 'w8ben' && classification === 'foreign_individual') ||
    (formType === 'w8bene' && classification === 'foreign_entity')
  )
}

/** The form(s) a business in `country` uploads, as the checklist names them. */
function taxFormNeeded(country: string): string {
  return country.toUpperCase() === 'US' ? 'W-9' : 'W-8BEN or W-8BEN-E'
}

function taxChecklistItem(
  vendor: Vendor,
  taxDocument: VendorTaxDocument | null,
  address: Address | null
): ChecklistItem {
  if (!address) {
    return item('tax', false, 'Add your business address, then upload your tax form')
  }
  const needed = taxFormNeeded(address.country)
  if (!vendor.taxClassification || !taxDocument) {
    return item('tax', false, `Upload your ${needed} tax form`)
  }
  if (taxDocument.status === 'rejected') {
    return item(
      'tax',
      false,
      `Your tax form was rejected${taxDocument.rejectedReason ? `: ${taxDocument.rejectedReason}` : ''} - upload a new one`
    )
  }
  // A form that no longer fits - the business address moved to another
  // country since it was uploaded. Only the checklist reacts; an active
  // vendor stays active.
  if (!taxFormFits(address.country, vendor.taxClassification, taxDocument.formType)) {
    return item(
      'tax',
      false,
      `Your business address is in ${address.country.toUpperCase()} - upload a ${needed} instead`
    )
  }
  return item('tax', true, '')
}

function item(key: string, complete: boolean, detail: string): ChecklistItem {
  return { key, complete, detail: complete ? null : detail }
}

/**
 * A service the vendor currently offers, whatever its review status: switched
 * on by the vendor and not turned off by an admin. One the vendor switched
 * off doesn't count toward onboarding and doesn't wait on review.
 */
function isOffered(service: VendorService): boolean {
  return service.active && service.adminDisabledAt === null
}

function payoutMethodDetail(
  vendor: Vendor,
  businessCountry: string | null,
  legacy: LegacyPayoutAccount | null
): string {
  // Legacy details linked at acceptance: say what's left to do with them.
  if (legacy) {
    const stripeLinked =
      !!legacy.stripeAccountId && vendor.stripeAccountId === legacy.stripeAccountId
    if (stripeLinked && vendor.payoutProvider === 'stripe') {
      return 'Your Stripe account from MakeXYZ is linked. Finish your details with Stripe'
    }
    if (legacy.paypalEmail && !vendor.paypalPayerId) {
      return `You were paid through PayPal at ${maskEmail(legacy.paypalEmail)}. Sign in with PayPal to keep using it`
    }
  }
  if (businessCountry && !availablePayoutProviders(businessCountry).includes('stripe')) {
    return `Connect PayPal to get paid (Stripe payouts aren't available in ${businessCountry})`
  }
  return 'Connect a payout account (Stripe or PayPal)'
}

/**
 * Everything the vendor themselves has to complete - `onboardingComplete` is
 * all of these, and submitting for review requires it.
 */
export async function getOnboardingSnapshot(vendor: Vendor): Promise<OnboardingSnapshot> {
  const [capabilities, services, taxDocument, defaultAddress, legacyPayout] = await Promise.all([
    VendorTechnologyCapability.query().where('vendorId', vendor.id).orderBy('technology', 'asc'),
    VendorService.query().where('vendorId', vendor.id).orderBy('service', 'asc'),
    latestTaxDocument(vendor.id),
    defaultBusinessAddress(vendor.id),
    claimedLegacyPayout(vendor.id),
  ])

  const agreementVersion = currentAgreementVersion()
  const businessCountry = defaultAddress?.country.toUpperCase() ?? null
  const checklist: ChecklistItem[] = [
    item(
      'profile',
      !!vendor.displayName && !!vendor.legalName,
      'Add your display name and legal business name'
    ),
    item('address', !!defaultAddress, 'Add a default business address'),
    // What the vendor offers: a printing technology, a service (design,
    // scanning, CNC), or both - a vendor that doesn't print needs no
    // technology. Each still needs an admin's approval (admin checklist).
    item(
      'capabilities',
      capabilities.some((capability) => capability.status !== 'rejected') ||
        services.some((service) => isOffered(service) && service.status !== 'rejected'),
      'Choose a printing technology or a service (design, scanning or CNC)'
    ),
    // Always the current version, even before its effective date: new
    // vendors sign the new terms straight away, and an existing vendor sees
    // the update due (hasCurrentAgreement decides what it gates, and when).
    item(
      'agreement',
      vendor.agreementVersion === agreementVersion,
      vendor.agreementVersion
        ? `Accept the updated vendor agreement (version ${agreementVersion})`
        : `Accept the vendor agreement (version ${agreementVersion})`
    ),
    taxChecklistItem(vendor, taxDocument, defaultAddress),
    item(
      'payout_method',
      isPayoutMethodReady(vendor),
      vendor.payoutMethodError
        ? `Reconnect your payout account: ${vendor.payoutMethodError}`
        : payoutMethodDetail(vendor, businessCountry, legacyPayout)
    ),
  ]

  const optionalChecklist: ChecklistItem[] = [
    item(
      'public_profile',
      !!vendor.profileSlug && !!vendor.bio && vendor.profilePublishedAt !== null,
      'Write a bio and publish your public profile'
    ),
    item(
      'accepting_inquiries',
      vendor.acceptingInquiries,
      'Turn on inquiries so customers can request quotes from you'
    ),
  ]

  return {
    capabilities,
    services,
    taxDocument,
    businessCountry,
    legacyPayout,
    checklist,
    onboardingComplete: checklist.every((entry) => entry.complete),
    optionalChecklist,
  }
}

/**
 * What an admin completes during review. Activation requires this and the
 * vendor's own checklist.
 */
export async function getAdminChecklist(
  vendor: Vendor,
  snapshot: Pick<OnboardingSnapshot, 'capabilities' | 'services' | 'taxDocument'>
): Promise<ChecklistItem[]> {
  const approved = snapshot.capabilities
    .filter((capability) => capability.status === 'approved')
    .map((capability) => capability.technology)
  const offered = snapshot.services.filter(isOffered)
  const approvedServices = offered.filter((service) => service.status === 'approved')
  const pending = [
    ...snapshot.capabilities
      .filter((capability) => capability.status === 'requested')
      .map((capability) => capability.technology),
    ...offered
      .filter((service) => service.status === 'requested')
      .map((service) => service.service),
  ]

  // Same rule computePayoutBreakdown applies per order at acceptance, checked
  // up front so an active vendor never trips over a missing rate on their
  // first order. Only printing has rates: services are paid through manual
  // quotes (line total less commission), so a vendor with no approved
  // technology has none to set.
  let missingRates: string[] = []
  if (approved.length > 0) {
    const [materials, rates] = await Promise.all([
      Material.query().whereIn('technology', approved).orderBy('name', 'asc'),
      VendorPayoutRate.query().where('vendorId', vendor.id),
    ])
    const rated = new Set(rates.map((rate) => rate.materialId))
    missingRates = materials.filter((material) => !rated.has(material.id)).map((m) => m.name)
  }

  return [
    item(
      'capabilities_reviewed',
      (approved.length > 0 || approvedServices.length > 0) && pending.length === 0,
      pending.length > 0
        ? `Review requested technologies and services: ${pending.join(', ')}`
        : 'Approve at least one technology or service'
    ),
    item(
      'tax_verified',
      snapshot.taxDocument?.status === 'verified',
      snapshot.taxDocument ? 'Verify the latest tax form' : 'No tax form uploaded yet'
    ),
    item(
      'payout_rates',
      missingRates.length === 0,
      `Set payout rates for: ${missingRates.join(', ')}`
    ),
  ]
}

async function audit(
  vendor: Vendor,
  userId: number | null,
  action: string,
  details: Record<string, unknown> = {},
  trx?: TransactionClientContract
) {
  await AuditEvent.create(
    {
      entityType: 'vendor',
      entityId: vendor.id,
      eventType: 'updated',
      userId,
      payload: { action, vendorUuid: vendor.uuid, ...details },
    },
    trx ? { client: trx } : {}
  )
}

function assertNotSuspended(vendor: Vendor) {
  if (vendor.status === 'suspended') {
    throw new VendorStatusError('Suspended vendors cannot change their onboarding details')
  }
}

/* ------------------------------------------------------------------------ */
/* Vendor-side steps                                                          */
/* ------------------------------------------------------------------------ */

export async function updateProfile(
  vendor: Vendor,
  input: { displayName?: string; legalName?: string; phone?: string | null }
): Promise<Vendor> {
  assertNotSuspended(vendor)
  // The display name is public (the directory), so it's moderated like the
  // rest of the profile - a block throws ProfileBlockedError.
  if (input.displayName !== undefined) {
    await moderateDisplayName(vendor, input.displayName)
  }
  vendor.merge(input)
  await vendor.save()
  return vendor
}

/**
 * Replaces the vendor's declared technologies with `technologies`:
 * - new ones, and previously rejected ones listed again, become 'requested'
 * - already requested/approved ones are left as they are
 * - ones not listed are removed (the vendor no longer offers them)
 */
export async function setCapabilities(vendor: Vendor, technologies: Technology[]): Promise<void> {
  assertNotSuspended(vendor)
  const wanted = new Set(technologies)

  await db.transaction(async (trx) => {
    const existing = await VendorTechnologyCapability.query({ client: trx }).where(
      'vendorId',
      vendor.id
    )
    const byTechnology = new Map(existing.map((capability) => [capability.technology, capability]))

    for (const capability of existing) {
      if (!wanted.has(capability.technology)) {
        await capability.useTransaction(trx).delete()
      }
    }

    for (const technology of wanted) {
      const capability = byTechnology.get(technology)
      if (!capability) {
        await VendorTechnologyCapability.create(
          { vendorId: vendor.id, technology, status: 'requested', isPreferred: false },
          { client: trx }
        )
      } else if (capability.status === 'rejected') {
        capability.merge({
          status: 'requested',
          isPreferred: false,
          reviewedAt: null,
          reviewedById: null,
        })
        await capability.useTransaction(trx).save()
      }
    }
  })
}

/**
 * Records acceptance of the agreement version currently in force. `ip` must
 * come from request.ip() (proxy-aware via config/app.ts trustProxy), never a
 * raw X-Forwarded-For entry.
 */
export async function acceptAgreement(
  vendor: Vendor,
  version: string,
  ip: string
): Promise<Vendor> {
  const current = currentAgreementVersion()
  if (version !== current) {
    throw new AgreementVersionError(
      `Agreement version ${version} is not current - the current version is ${current}`
    )
  }

  vendor.merge({
    agreementVersion: current,
    agreementAcceptedAt: DateTime.now(),
    agreementAcceptedIp: ip,
  })
  await vendor.save()
  await audit(vendor, vendor.userId, 'agreement_accepted', { version: current, ip })
  return vendor
}

/**
 * Stores a new W-9/W-8 as the vendor's current tax document. Every upload is
 * a new row - earlier ones stay as history, and the latest is the current one.
 * The form must fit the country of the vendor's business address
 * (taxFormFits), checked before anything is stored.
 */
export async function uploadTaxDocument(
  vendor: Vendor,
  input: { taxClassification: TaxClassification; formType: TaxFormType; file: MultipartFile }
): Promise<VendorTaxDocument> {
  const address = await defaultBusinessAddress(vendor.id)
  if (!address) {
    throw new TaxFormNotAllowedError(
      'Add your business address first - the tax form depends on where your business is',
      'address_required'
    )
  }
  if (!taxFormFits(address.country, input.taxClassification, input.formType)) {
    const needed =
      address.country.toUpperCase() === 'US'
        ? 'a W-9 with a US tax classification'
        : 'a W-8BEN (foreign individual) or W-8BEN-E (foreign entity)'
    throw new TaxFormNotAllowedError(
      `Your business address is in ${address.country.toUpperCase()} - upload ${needed}`,
      'tax_form_mismatch'
    )
  }

  const documentUuid = string.uuid()
  const storageKey = taxFormStorageKey(vendor.uuid, documentUuid)
  await input.file.moveToDisk(storageKey)

  return db.transaction(async (trx) => {
    vendor.taxClassification = input.taxClassification
    await vendor.useTransaction(trx).save()

    return VendorTaxDocument.create(
      {
        uuid: documentUuid,
        vendorId: vendor.id,
        formType: input.formType,
        storageKey,
        originalName: input.file.clientName,
      },
      { client: trx }
    )
  })
}

/**
 * Where a vendor's tax form is stored: its own top-level prefix, outside
 * S3_FILE_STORAGE_KEY (project files, attachments, images), one folder per
 * vendor. Tax forms hold TINs/SSNs, so keeping them apart lets the bucket
 * policy treat them separately. The key is saved on the document row, so
 * changing the prefix only affects new uploads.
 */
export function taxFormStorageKey(vendorUuid: string, documentUuid: string): string {
  return `${storageConfig.taxFormsPrefix}/${vendorUuid}/${documentUuid}.pdf`
}

/** onboarding -> pending_review, once the vendor's own checklist is complete. */
export async function submitForReview(vendor: Vendor): Promise<Vendor> {
  if (vendor.status !== 'onboarding') {
    throw new VendorStatusError(
      `Only onboarding vendors can submit for review (status: ${vendor.status})`
    )
  }

  const snapshot = await getOnboardingSnapshot(vendor)
  if (!snapshot.onboardingComplete) {
    throw new ChecklistIncompleteError(
      'Complete every onboarding step before submitting',
      snapshot.checklist
    )
  }

  vendor.merge({ status: 'pending_review', submittedAt: DateTime.now() })
  await vendor.save()
  await audit(vendor, vendor.userId, 'submitted_for_review')

  // TODO(mail): notify admins that vendor <displayName> (<vendor.uuid>) is ready
  // for review, linking to the admin vendor page.

  return vendor
}

/* ------------------------------------------------------------------------ */
/* Admin review                                                               */
/* ------------------------------------------------------------------------ */

/**
 * Approves or rejects a capability the vendor requested. `isPreferred` only
 * sticks on an approved capability - a rejected one can never be preferred.
 */
export async function reviewCapability(
  vendor: Vendor,
  technology: Technology,
  decision: { status: 'approved' | 'rejected'; isPreferred?: boolean },
  adminUserId: number
): Promise<VendorTechnologyCapability> {
  const capability = await VendorTechnologyCapability.query()
    .where('vendorId', vendor.id)
    .where('technology', technology)
    .first()
  if (!capability) {
    throw new CapabilityNotRequestedError(`Vendor ${vendor.uuid} has not requested ${technology}`)
  }

  capability.merge({
    status: decision.status,
    isPreferred:
      decision.status === 'approved' ? (decision.isPreferred ?? capability.isPreferred) : false,
    reviewedAt: DateTime.now(),
    reviewedById: adminUserId,
  })
  await capability.save()
  await audit(vendor, adminUserId, `capability_${decision.status}`, {
    technology,
    isPreferred: capability.isPreferred,
  })

  if (decision.status === 'rejected') {
    // TODO(mail): tell the vendor their <technology> capability was not
    // approved, and that they can contact MakeXYZ or request it again.
  }

  return capability
}

/**
 * Approves or rejects a service (design, scanning, CNC) the vendor listed -
 * the service counterpart of reviewCapability. Only approved services are
 * listed in the directory or count toward activation.
 */
export async function reviewService(
  vendor: Vendor,
  service: ServiceName,
  decision: { status: 'approved' | 'rejected' },
  adminUserId: number
): Promise<VendorService> {
  const row = await VendorService.query()
    .where('vendorId', vendor.id)
    .where('service', service)
    .first()
  if (!row) {
    throw new ServiceNotRequestedError(`Vendor ${vendor.uuid} has not listed ${service}`)
  }

  row.merge({ status: decision.status, reviewedAt: DateTime.now(), reviewedById: adminUserId })
  await row.save()
  await audit(vendor, adminUserId, `service_${decision.status}`, { service })

  if (decision.status === 'rejected') {
    // TODO(mail): tell the vendor their <service> service was not approved,
    // and that they can contact MakeXYZ or list it again.
  }

  return row
}

async function currentUnreviewedTaxDocument(vendor: Vendor): Promise<VendorTaxDocument> {
  const document = await latestTaxDocument(vendor.id)
  if (!document) {
    throw new TaxDocumentNotFoundError(`Vendor ${vendor.uuid} has no tax document`)
  }
  if (document.status !== 'uploaded') {
    throw new TaxDocumentAlreadyReviewedError(
      `The current tax document is already ${document.status}`
    )
  }
  return document
}

export async function verifyTaxDocument(
  vendor: Vendor,
  adminUserId: number
): Promise<VendorTaxDocument> {
  const document = await currentUnreviewedTaxDocument(vendor)
  document.merge({ verifiedAt: DateTime.now(), verifiedById: adminUserId })
  await document.save()
  await audit(vendor, adminUserId, 'tax_document_verified', { documentUuid: document.uuid })
  return document
}

export async function rejectTaxDocument(
  vendor: Vendor,
  reason: string,
  adminUserId: number
): Promise<VendorTaxDocument> {
  const document = await currentUnreviewedTaxDocument(vendor)
  document.merge({ rejectedAt: DateTime.now(), rejectedReason: reason })
  await document.save()
  await audit(vendor, adminUserId, 'tax_document_rejected', { documentUuid: document.uuid, reason })

  // TODO(mail): tell the vendor their tax form was rejected, with `reason`, and
  // ask them to upload a corrected one.

  return document
}

/** pending_review -> active, once both checklists are complete. */
export async function activateVendor(vendor: Vendor, adminUserId: number): Promise<Vendor> {
  if (vendor.status !== 'pending_review') {
    throw new VendorStatusError(
      `Only vendors pending review can be activated (status: ${vendor.status})`
    )
  }

  const snapshot = await getOnboardingSnapshot(vendor)
  const adminChecklist = await getAdminChecklist(vendor, snapshot)
  if (!snapshot.onboardingComplete || !adminChecklist.every((entry) => entry.complete)) {
    throw new ChecklistIncompleteError(
      'Every onboarding and review item must be complete before activation',
      snapshot.checklist,
      adminChecklist
    )
  }

  vendor.merge({
    status: 'active',
    activatedAt: DateTime.now(),
    activatedById: adminUserId,
    suspendedAt: null,
    suspensionReason: null,
  })
  await vendor.save()
  await audit(vendor, adminUserId, 'activated')

  // TODO(mail): "you're live" email to the vendor - they can now see and accept
  // orders for their approved technologies.

  return vendor
}

/**
 * active -> suspended. A suspended vendor can't accept new orders or count for
 * routing, but can still finish orders already accepted - see
 * docs/VENDOR_ONBOARDING.md.
 */
export async function suspendVendor(
  vendor: Vendor,
  reason: string,
  adminUserId: number
): Promise<Vendor> {
  if (vendor.status !== 'active') {
    throw new VendorStatusError(`Only active vendors can be suspended (status: ${vendor.status})`)
  }

  vendor.merge({ status: 'suspended', suspendedAt: DateTime.now(), suspensionReason: reason })
  await vendor.save()
  await audit(vendor, adminUserId, 'suspended', { reason })

  // TODO(mail): tell the vendor they've been suspended, with `reason`, and that
  // orders they've already accepted should still be completed.

  return vendor
}

/** suspended -> active. */
export async function reinstateVendor(vendor: Vendor, adminUserId: number): Promise<Vendor> {
  if (vendor.status !== 'suspended') {
    throw new VendorStatusError(
      `Only suspended vendors can be reinstated (status: ${vendor.status})`
    )
  }

  vendor.merge({ status: 'active', suspendedAt: null, suspensionReason: null })
  await vendor.save()
  await audit(vendor, adminUserId, 'reinstated')

  // TODO(mail): tell the vendor they've been reinstated and can accept orders again.

  return vendor
}

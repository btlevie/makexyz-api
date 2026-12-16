import vine from '@vinejs/vine'

/** Accepted values for GET /v1/admin/vendors?status=. */
export const VENDOR_STATUSES: readonly string[] = [
  'onboarding',
  'pending_review',
  'active',
  'suspended',
]

/** `isPreferred` only applies to an approved capability - see reviewCapability. */
export const reviewCapabilityValidator = vine.create({
  status: vine.enum(['approved', 'rejected'] as const),
  isPreferred: vine.boolean().optional(),
})

/** An admin's decision on a service the vendor listed - see reviewService. */
export const reviewServiceValidator = vine.create({
  status: vine.enum(['approved', 'rejected'] as const),
})

export const rejectTaxDocumentValidator = vine.create({
  reason: vine.string().trim().minLength(1).maxLength(255),
})

/** The legacy app email whose payout details to link (legacy_payout_account_service.ts). */
export const linkLegacyPayoutValidator = vine.create({
  email: vine.string().trim().email().maxLength(254),
})

export const suspendVendorValidator = vine.create({
  reason: vine.string().trim().minLength(1).maxLength(255),
})

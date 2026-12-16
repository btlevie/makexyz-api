import { BaseTransformer } from '@adonisjs/core/transformers'
import type Vendor from '#models/vendor'
import {
  currentAgreementEffectiveAt,
  currentAgreementVersion,
  getOnboardingSnapshot,
  type OnboardingSnapshot,
} from '#services/vendor_onboarding_service'
import { availablePayoutProviders } from '#services/vendor_payout_method_service'
import { maskEmail } from '#services/legacy_payout_account_service'

/**
 * The onboarding payload shared by the vendor's own view and the admin view
 * (admin_vendor_transformer.ts adds to it). Storage keys and payout account
 * ids are never exposed.
 */
export function onboardingPayload(vendor: Vendor, snapshot: OnboardingSnapshot) {
  const taxDocument = snapshot.taxDocument
  return {
    uuid: vendor.uuid,
    status: vendor.status,
    displayName: vendor.displayName,
    legalName: vendor.legalName,
    phone: vendor.phone,
    taxClassification: vendor.taxClassification,
    submittedAt: vendor.submittedAt,
    activatedAt: vendor.activatedAt,
    suspendedAt: vendor.suspendedAt,
    suspensionReason: vendor.suspensionReason,
    agreement: {
      currentVersion: currentAgreementVersion(),
      // When the current version starts gating orders and quotes (null: no
      // date set, so it already does). Before then a vendor on an earlier
      // version keeps working, and can accept the new one early.
      effectiveAt: currentAgreementEffectiveAt()?.toISO() ?? null,
      acceptedVersion: vendor.agreementVersion,
      acceptedAt: vendor.agreementAcceptedAt,
    },
    capabilities: snapshot.capabilities.map((capability) => ({
      technology: capability.technology,
      status: capability.status,
      isPreferred: capability.isPreferred,
      reviewedAt: capability.reviewedAt,
    })),
    services: snapshot.services.map((service) => ({
      service: service.service,
      status: service.status,
      active: service.active,
      disabledByAdmin: service.adminDisabledAt !== null,
      reviewedAt: service.reviewedAt,
    })),
    taxDocument: taxDocument
      ? {
          uuid: taxDocument.uuid,
          formType: taxDocument.formType,
          originalName: taxDocument.originalName,
          status: taxDocument.status,
          rejectedReason: taxDocument.rejectedReason,
          createdAt: taxDocument.createdAt,
        }
      : null,
    // Which payout providers the vendor can connect, from their business
    // address country (Stripe only where config/payouts.ts lists it). With no
    // address yet, both are shown - Stripe asks for the address first.
    payoutOptions: {
      businessCountry: snapshot.businessCountry,
      availableProviders: snapshot.businessCountry
        ? availablePayoutProviders(snapshot.businessCountry)
        : ['stripe', 'paypal'],
    },
    // Payout details carried over from the legacy app - never the account id
    // or the full PayPal address. null when nothing was linked.
    legacyPayout: legacyPayoutPayload(vendor, snapshot),
    checklist: snapshot.checklist,
    onboardingComplete: snapshot.onboardingComplete,
    optionalChecklist: snapshot.optionalChecklist,
  }
}

function legacyPayoutPayload(vendor: Vendor, snapshot: OnboardingSnapshot) {
  const legacy = snapshot.legacyPayout
  if (!legacy) return null
  return {
    stripeLinked: !!legacy.stripeAccountId && vendor.stripeAccountId === legacy.stripeAccountId,
    paypalEmailHint: legacy.paypalEmail ? maskEmail(legacy.paypalEmail) : null,
    // Signed in with the PayPal account whose email matches the legacy one.
    paypalConfirmed: legacy.paypalConfirmedAt !== null,
    primaryMethod: legacy.primaryMethod,
  }
}

/** The vendor's own onboarding status and checklist - see docs/VENDOR_ONBOARDING.md. */
export default class VendorOnboardingTransformer extends BaseTransformer<Vendor> {
  async toObject() {
    return onboardingPayload(this.resource, await getOnboardingSnapshot(this.resource))
  }
}

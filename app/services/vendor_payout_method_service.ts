/**
 * How a vendor gets paid: Stripe Connect (Express) or PayPal, chosen by the
 * vendor. A vendor must have a ready payout method before they can accept an
 * order (see order_acceptance_service.ts), so a payout can never come due
 * with nowhere to send it.
 *
 * Account identifiers are only ever obtained from the provider, never typed
 * in by the vendor:
 *   - Stripe: the server creates the Express account and stores its
 *     `acct_...` id on the vendor before handing back the onboarding link.
 *   - PayPal: the vendor signs in with PayPal (Log in with PayPal) and the
 *     verified payer_id it returns is stored - PayPal has no way to verify a
 *     typed email belongs to a live account.
 *
 * Switching rails keeps the other rail's account, so switching back doesn't
 * need re-onboarding.
 *
 * Stripe is only for vendors whose default business address is in a country
 * listed in config/payouts.ts - the US (see there for why); everyone else
 * uses PayPal. A Stripe account's country is fixed, so a vendor whose
 * business moves out of it is flagged until they connect PayPal (or a Stripe
 * account in a supported country).
 */
import { DateTime } from 'luxon'
import payoutsConfig from '#config/payouts'
import encryption from '@adonisjs/core/services/encryption'
import string from '@adonisjs/core/helpers/string'
import Vendor from '#models/vendor'
import { getStripeConnectClient } from '#services/stripe_connect_service'
import { getPaypalIdentityClient, PaypalIdentityError } from '#services/paypal_identity_service'
import { requeueAfterPayoutMethodFixed } from '#services/vendor_payout_service'
import { defaultBusinessAddress } from '#services/vendor_onboarding_service'
import { confirmLegacyPaypal } from '#services/legacy_payout_account_service'

const PAYPAL_CONNECT_PURPOSE = 'vendor-paypal-connect'

export class PayoutMethodNotReadyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PayoutMethodNotReadyError'
  }
}

/** The PayPal callback's state is missing, expired, tampered with, or another vendor's. */
export class PaypalConnectStateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaypalConnectStateError'
  }
}

/** The PayPal account can't receive payouts (unverified, or PayPal returned no payer id). */
export class PaypalAccountNotEligibleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaypalAccountNotEligibleError'
  }
}

/** The PayPal account is already connected to a different vendor. */
export class PayoutAccountInUseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PayoutAccountInUseError'
  }
}

/** Stripe can't be set up for this vendor: no business address yet, or an unsupported country. */
export class StripeCountryError extends Error {
  constructor(
    message: string,
    readonly code: 'address_required' | 'country_unsupported'
  ) {
    super(message)
    this.name = 'StripeCountryError'
  }
}

/** The payout method error set when the business address moves away from the Stripe account's country. */
export const STRIPE_COUNTRY_MOVED_ERROR =
  "Your business moved out of your Stripe account's country - connect PayPal to keep getting paid"

export function stripeSupportsCountry(country: string): boolean {
  return payoutsConfig.stripeCountries.includes(country.toUpperCase())
}

/** The country of the vendor's Stripe account - accounts made before it was recorded are US. */
export function stripeAccountCountry(vendor: Vendor): string | null {
  if (!vendor.stripeAccountId) return null
  return vendor.stripeAccountCountry ?? 'US'
}

/** The payout providers a vendor whose business is in `country` can use. */
export function availablePayoutProviders(country: string | null): Array<'stripe' | 'paypal'> {
  return country && stripeSupportsCountry(country) ? ['stripe', 'paypal'] : ['paypal']
}

export type PayoutMethodStatus = 'needs_setup' | 'ready' | 'needs_attention'

export function isPayoutMethodReady(vendor: Vendor): boolean {
  if (vendor.payoutMethodError) {
    return false
  }
  if (vendor.payoutProvider === 'stripe') {
    return !!vendor.stripeAccountId && !!vendor.stripePayoutsEnabled
  }
  if (vendor.payoutProvider === 'paypal') {
    return !!vendor.paypalPayerId
  }
  return false
}

export function payoutMethodStatus(vendor: Vendor): PayoutMethodStatus {
  if (vendor.payoutMethodError) {
    return 'needs_attention'
  }
  return isPayoutMethodReady(vendor) ? 'ready' : 'needs_setup'
}

/** Where a payout to this vendor goes on their current rail. */
export function payoutDestination(vendor: Vendor): string | null {
  if (vendor.payoutProvider === 'stripe') return vendor.stripeAccountId
  if (vendor.payoutProvider === 'paypal') return vendor.paypalPayerId
  return null
}

export function assertPayoutMethodReady(vendor: Vendor): void {
  if (!isPayoutMethodReady(vendor)) {
    const reason =
      payoutMethodStatus(vendor) === 'needs_attention'
        ? `your payout account needs attention (${vendor.payoutMethodError})`
        : 'you have not finished setting up how you get paid'
    throw new PayoutMethodNotReadyError(`Can't accept orders yet: ${reason}`)
  }
}

/**
 * Returns a fresh Stripe onboarding link. The Express account is created -
 * and its id saved on the vendor - before the link is built, so a vendor who
 * abandons onboarding halfway resumes with the same account.
 */
export async function startStripeOnboarding(vendor: Vendor): Promise<string> {
  const client = getStripeConnectClient()

  const address = await defaultBusinessAddress(vendor.id)
  if (!address) {
    throw new StripeCountryError(
      'Add your business address first - payouts depend on where your business is',
      'address_required'
    )
  }
  const country = address.country.toUpperCase()
  if (!stripeSupportsCountry(country)) {
    throw new StripeCountryError(
      `Stripe payouts aren't available for businesses in ${country} - connect PayPal instead`,
      'country_unsupported'
    )
  }

  // A Stripe account can't change country, so a vendor who moved (between
  // supported countries) gets a new one; the old account keeps whatever it
  // was already paid.
  if (!vendor.stripeAccountId || stripeAccountCountry(vendor) !== country) {
    await vendor.load('user')
    const { accountId } = await client.createExpressAccount({
      email: vendor.user?.email ?? null,
      vendorUuid: vendor.uuid,
      country,
    })
    vendor.stripeAccountId = accountId
    vendor.stripeAccountCountry = country
    vendor.stripePayoutsEnabled = false
  }
  vendor.payoutProvider = 'stripe'
  await vendor.save()

  return client.createOnboardingLink(vendor.stripeAccountId!)
}

/**
 * Re-reads the connected account's payouts_enabled - called when the vendor
 * comes back from onboarding (GET /v1/vendor/payout-method) and before every
 * Stripe transfer. A vendor whose payouts were failing is recovered here once
 * Stripe says the account can receive them again.
 */
export async function refreshStripeStatus(vendor: Vendor): Promise<Vendor> {
  if (!vendor.stripeAccountId) {
    return vendor
  }

  const { payoutsEnabled } = await getStripeConnectClient().retrieveAccount(vendor.stripeAccountId)
  vendor.stripePayoutsEnabled = payoutsEnabled

  // A country mismatch isn't fixed by Stripe re-enabling payouts - only by
  // reconnecting (startStripeOnboarding replaces the account).
  const countryMoved = vendor.payoutMethodError === STRIPE_COUNTRY_MOVED_ERROR
  const recovered =
    payoutsEnabled &&
    vendor.payoutProvider === 'stripe' &&
    !!vendor.payoutMethodError &&
    (!countryMoved || !(await stripeCountryMismatch(vendor)))
  if (recovered) {
    vendor.payoutMethodError = null
    vendor.payoutMethodErrorAt = null
  }
  await vendor.save()

  if (recovered) {
    await requeueAfterPayoutMethodFixed(vendor)
  }
  return vendor
}

/**
 * The Log in with PayPal URL. `state` is encrypted and expires, binding the
 * callback to this vendor - it's also the CSRF guard.
 */
export function startPaypalConnect(vendor: Vendor): string {
  const state = String(
    encryption.encrypt(
      { vendorId: vendor.id, nonce: string.random(16) },
      '10 minutes',
      PAYPAL_CONNECT_PURPOSE
    )
  )
  return getPaypalIdentityClient().buildAuthorizeUrl(state)
}

export async function completePaypalConnect(
  vendor: Vendor,
  code: string,
  state: string
): Promise<Vendor> {
  const decoded = encryption.decrypt<{ vendorId: number }>(state, PAYPAL_CONNECT_PURPOSE)
  if (!decoded || decoded.vendorId !== vendor.id) {
    throw new PaypalConnectStateError('PayPal sign-in expired or is invalid - please try again')
  }

  let identity
  try {
    identity = await getPaypalIdentityClient().fetchIdentity(code)
  } catch (error) {
    if (error instanceof PaypalIdentityError) {
      throw new PaypalAccountNotEligibleError(
        `Couldn't verify your PayPal account: ${error.message}`
      )
    }
    throw error
  }

  if (!identity.payerId || !identity.verifiedAccount) {
    throw new PaypalAccountNotEligibleError(
      'This PayPal account is not verified - verify it with PayPal, then connect it again'
    )
  }

  const takenBy = await Vendor.query()
    .where('paypalPayerId', identity.payerId)
    .whereNot('id', vendor.id)
    .first()
  if (takenBy) {
    throw new PayoutAccountInUseError('This PayPal account is already connected to another vendor')
  }

  const hadError = !!vendor.payoutMethodError
  vendor.merge({
    paypalPayerId: identity.payerId,
    paypalEmail: identity.email,
    payoutProvider: 'paypal',
    payoutMethodError: null,
    payoutMethodErrorAt: null,
  })
  await vendor.save()
  // The legacy PayPal address is only ever compared, never paid to.
  await confirmLegacyPaypal(vendor, identity.email)

  if (hadError) {
    await requeueAfterPayoutMethodFixed(vendor)
  }
  return vendor
}

/** Whether the vendor's default business address is now in a different country from their Stripe account. */
async function stripeCountryMismatch(vendor: Vendor): Promise<boolean> {
  const accountCountry = stripeAccountCountry(vendor)
  if (!accountCountry) return false
  const address = await defaultBusinessAddress(vendor.id)
  // No address (removed): nothing to compare against - the account stands.
  return !!address && address.country.toUpperCase() !== accountCountry
}

/**
 * Called after any change to the vendor's addresses. A vendor paid by Stripe
 * whose business address moved to another country is flagged - acceptance
 * blocked, payouts held - until they connect PayPal. Moving back clears the
 * flag and re-queues held payouts.
 */
export async function checkStripeCountry(vendor: Vendor): Promise<void> {
  if (vendor.payoutProvider !== 'stripe' || !vendor.stripeAccountId) return
  const mismatch = await stripeCountryMismatch(vendor)
  if (mismatch && !vendor.payoutMethodError) {
    await flagPayoutMethodError(vendor, STRIPE_COUNTRY_MOVED_ERROR)
  } else if (!mismatch && vendor.payoutMethodError === STRIPE_COUNTRY_MOVED_ERROR) {
    vendor.payoutMethodError = null
    vendor.payoutMethodErrorAt = null
    await vendor.save()
    await requeueAfterPayoutMethodFixed(vendor)
  }
}

/** Records that a payout failed because of the vendor's own account. */
export async function flagPayoutMethodError(vendor: Vendor, reason: string): Promise<void> {
  vendor.payoutMethodError = reason.slice(0, 255)
  vendor.payoutMethodErrorAt = DateTime.now()
  await vendor.save()

  // TODO(mail): tell the vendor a payout couldn't be sent to their account
  // (`reason`), that new order acceptance is blocked, and that reconnecting
  // their payout account re-queues everything held.
}

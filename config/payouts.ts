/**
 * Where vendor payouts can go. See vendor_payout_method_service.ts and
 * docs/VENDOR_ONBOARDING.md › Payout country.
 */
const payoutsConfig = {
  /**
   * Countries a Stripe Express account can be created in for a vendor (ISO
   * 3166-1 alpha-2). US only: vendors anywhere else are paid through PayPal.
   *
   * Why not other countries: a US platform can only transfer to accounts in
   * Canada, the UK, the EEA and Switzerland, and only under Stripe's `full`
   * service agreement - which can require the `card_payments` capability,
   * making the vendor a merchant in Stripe's eyes. The `recipient` agreement
   * (transfers only) can't receive cross-border payouts at all. Neither fits
   * our model of taking the payment and paying the vendor. Revisit only with
   * Stripe confirming transfers-only accounts for a given country.
   */
  stripeCountries: ['US'] as readonly string[],
}

export default payoutsConfig

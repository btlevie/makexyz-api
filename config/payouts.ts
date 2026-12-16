/**
 * Where vendor payouts can go. See vendor_payout_method_service.ts and
 * docs/plans/vendor_tax_and_agreement.md (section 5).
 */
const payoutsConfig = {
  /**
   * Countries a Stripe Express account can be created in for a vendor (ISO
   * 3166-1 alpha-2). US accounts are ordinary; every other country is a
   * cross-border payouts account (Stripe's `recipient` service agreement,
   * transfers only). Keep in step with Stripe's cross-border payouts country
   * list - check it before adding a country, and if Stripe drops one, take it
   * out here. Vendors anywhere else are offered PayPal only.
   */
  stripeCountries: [
    'US',
    // Europe
    'AT',
    'BE',
    'BG',
    'CH',
    'CY',
    'CZ',
    'DE',
    'DK',
    'EE',
    'ES',
    'FI',
    'FR',
    'GB',
    'GR',
    'HR',
    'HU',
    'IE',
    'IS',
    'IT',
    'LI',
    'LT',
    'LU',
    'LV',
    'MT',
    'NL',
    'NO',
    'PL',
    'PT',
    'RO',
    'SE',
    'SI',
    'SK',
    // Americas
    'CA',
    'MX',
    // Asia-Pacific
    'AU',
    'HK',
    'JP',
    'NZ',
    'SG',
  ] as readonly string[],
}

export default payoutsConfig

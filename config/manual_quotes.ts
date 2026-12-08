/**
 * Manual quote limits and outlier thresholds (docs/plans/manual_quotes.md,
 * section 4). Outliers never block a send - they open a `quote_outlier`
 * moderation case after it.
 */
const manualQuotesConfig = {
  /** Used when MANUAL_QUOTE_COMMISSION_RATE is unset or invalid - never zero by accident. */
  defaultCommissionRate: '15.00',
  expiry: { defaultDays: 30, maxDays: 90 },
  maxLines: 100,
  fulfilment: {
    /**
     * A manual order shipped on vendor-entered tracking with no carrier
     * delivery after this many days opens an `unconfirmed_delivery` case.
     */
    unconfirmedDeliveryDays: 21,
    /** This many vendor cancellations of manual orders ... */
    cancellationCaseThreshold: 3,
    /** ... within this many days opens a `behavioral` case. */
    cancellationWindowDays: 90,
  },
  outliers: {
    /** A quote total (before tax) above this. */
    totalCeiling: '25000.00',
    /** A unit price below this ... */
    unitPriceFloor: '0.05',
    /** ... on a line with at least this many units. */
    bulkQuantity: 1000,
    /** A shipping line above this share of the part/service subtotal. */
    shippingShareMax: 0.5,
    /** A total this many times the previous sent revision's (either direction). */
    revisionJumpFactor: 10,
  },
}

export default manualQuotesConfig

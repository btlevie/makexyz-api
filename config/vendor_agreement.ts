/**
 * Vendor agreement re-acceptance emails (agreement_notice_service.ts,
 * docs/VENDOR_ONBOARDING.md › Agreement versions).
 */
const vendorAgreementConfig = {
  /** The reminder goes out this many days before the effective date. */
  reminderDaysBefore: 5,
  /**
   * The draft agreement promises at least this much notice of a new version.
   * Not enforced - the job logs a warning when a first notice goes out with
   * less, so whoever set the date finds out.
   */
  minimumNoticeDays: 30,
}

export default vendorAgreementConfig

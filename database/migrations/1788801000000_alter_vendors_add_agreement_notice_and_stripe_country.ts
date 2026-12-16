import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * docs/plans/vendor_tax_and_agreement.md, sections 4 and 5.
 *
 * Agreement re-acceptance emails (NotifyAgreementUpdate job) - what each
 * vendor has been told about the current VENDOR_AGREEMENT_VERSION, so every
 * email goes out once:
 * - `agreement_notified_version`: the version the vendor got a notice for.
 * - `agreement_notified_effective_at`: the effective date they were told
 *   (null = "in effect now"). Only a move to an earlier date emails again.
 * - `agreement_reminded_version`: the version they got the pre-deadline
 *   reminder for; cleared when the date moves earlier.
 *
 * `stripe_account_country`: the country the Stripe connected account was
 * created in. It can't change on Stripe's side, so a vendor whose business
 * moves country has to reconnect.
 */
export default class extends BaseSchema {
  protected tableName = 'vendors'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('agreement_notified_version').nullable()
      table.timestamp('agreement_notified_effective_at').nullable()
      table.string('agreement_reminded_version').nullable()
      table.string('stripe_account_country', 2).nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('stripe_account_country')
      table.dropColumn('agreement_reminded_version')
      table.dropColumn('agreement_notified_effective_at')
      table.dropColumn('agreement_notified_version')
    })
  }
}

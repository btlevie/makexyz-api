import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Payout details carried over from the legacy app, keyed by the vendor's
 * email (docs/plans/vendor_tax_and_agreement.md, section 6). Filled once by
 * `node ace legacy:import-payout-accounts`, before vendors are invited; a row
 * is claimed - copied onto the vendor - when that email accepts its
 * invitation (invitation_service.ts).
 *
 * - The Stripe account was created under MakeXYZ's own Stripe platform, and
 *   the import confirmed it with Stripe, so it's linked as is.
 * - The PayPal email is only a hint: the legacy app took it as typed, so it
 *   is never a payout destination. The vendor signs in with PayPal instead.
 *
 * The server won't start while this table is empty (start/legacy_import_check.ts).
 */
export default class extends BaseSchema {
  protected tableName = 'legacy_payout_accounts'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.uuid('uuid').notNullable().unique()
      // Normalized like invitations (trimmed, lower-case).
      table.string('email').notNullable().unique()

      table.string('stripe_account_id').nullable().unique()
      table.enum('stripe_account_type', ['custom', 'express', 'standard']).nullable()
      table.string('stripe_country', 2).nullable()
      // Snapshot at import; the live value is re-read from Stripe later.
      table.boolean('stripe_payouts_enabled').notNullable().defaultTo(false)
      table.timestamp('stripe_verified_at').nullable()

      table.string('paypal_email').nullable()
      table.enum('primary_method', ['stripe', 'paypal']).nullable()

      table
        .integer('vendor_id')
        .unsigned()
        .nullable()
        .unique()
        .references('id')
        .inTable('vendors')
        .onDelete('SET NULL')
      table.timestamp('claimed_at').nullable()
      // The vendor signed in with the PayPal account whose email matches.
      table.timestamp('paypal_confirmed_at').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

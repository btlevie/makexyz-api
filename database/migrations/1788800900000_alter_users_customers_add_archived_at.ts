import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Deleting a customer account archives it (account_archive_service.ts): the
 * rows stay, because orders, payments and ratings point at them and have to
 * be kept, but the account behaves as gone.
 *
 * - `customers.archived_at`: the customer side is hidden - identity_service
 *   treats the user as having no customer record.
 * - `users.archived_at`: the whole login is gone (set only when the user had
 *   nothing but a customer side - a vendor or admin keeps their login). An
 *   archived user can't sign in, and any session they still hold is dropped.
 *
 * Signing up again with the same email, once its link is confirmed,
 * reactivates both (signup_service.ts).
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('users', (table) => {
      table.timestamp('archived_at').nullable()
    })
    this.schema.alterTable('customers', (table) => {
      table.timestamp('archived_at').nullable()
    })
  }

  async down() {
    this.schema.alterTable('customers', (table) => {
      table.dropColumn('archived_at')
    })
    this.schema.alterTable('users', (table) => {
      table.dropColumn('archived_at')
    })
  }
}

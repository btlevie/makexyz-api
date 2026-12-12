import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'users'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('uuid').unique().notNullable()
      table.string('email', 254).notNullable().unique()
      table.string('password').notNullable()
      table.string('full_name').nullable()
      // Set when the user proves they own `email` (a signed link, or accepting
      // an emailed invitation). Required before a customer can start an
      // inquiry to a vendor - see email_verification_service.ts.
      table.timestamp('email_verified_at').nullable()
      // Account-wide suspension: covers both the customer and vendor roles
      // (account_suspension_service.ts). A suspended vendor's Vendor row is
      // also set to 'suspended'.
      table.timestamp('suspended_at').nullable()
      table.text('suspension_reason').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

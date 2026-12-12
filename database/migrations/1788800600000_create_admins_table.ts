import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Who is an admin. Identity comes from records, not a role column: a user is
 * a customer with a customers row, a vendor with a vendors row, and an admin
 * with an active row here (revoked_at null). Revoking keeps the row for audit.
 * Who granted it is recorded by the invitation (invited_by_id) and its
 * audit events.
 */
export default class extends BaseSchema {
  protected tableName = 'admins'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('uuid').unique().notNullable()
      table
        .integer('user_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.timestamp('revoked_at').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A customer signup waiting on its email link (signup_service.ts).
 *
 * Signup doesn't create a user: it stores the details here and emails a link,
 * and the account is created (or an archived one reactivated) only when the
 * mailbox owner opens it. So email is deliberately not unique - several
 * pending signups may name the same address, none of them reserve it, and the
 * first to be confirmed wins. Confirming deletes every row for that email.
 *
 * `password` is already hashed. `project_id` is the instant-quote project
 * whose grant the signup request carried (same browser), claimed on confirm.
 */
export default class extends BaseSchema {
  protected tableName = 'pending_signups'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('uuid').unique().notNullable()
      table.string('email', 254).notNullable().index()
      table.string('first_name').notNullable()
      table.string('last_name').notNullable()
      table.string('password').notNullable()
      table
        .integer('project_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('projects')
        .onDelete('SET NULL')
      table.timestamp('expires_at').notNullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

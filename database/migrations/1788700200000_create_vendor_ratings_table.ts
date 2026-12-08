import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'vendor_ratings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.uuid('uuid').unique().notNullable()
      table
        .integer('vendor_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('vendors')
        .onDelete('CASCADE')
      // One rating per delivered order, by its customer (vendor_rating_service.ts).
      // Null for ratings imported from the legacy app.
      table
        .integer('order_id')
        .unsigned()
        .nullable()
        .unique()
        .references('id')
        .inTable('orders')
        .onDelete('SET NULL')
      table
        .integer('customer_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('customers')
        .onDelete('SET NULL')
      table.integer('stars').notNullable()
      // Optional text, moderated before it's shown. On an instant-quote order
      // it's staff-only feedback - the customer never learned who made the
      // part, and showing it on the vendor's profile would reveal that.
      table.text('body').nullable()
      table.enum('body_visibility', ['public', 'staff_only']).notNullable().defaultTo('public')
      // The body's moderation: shown only when approved. Null without a body.
      table.enum('body_status', ['approved', 'pending_review', 'rejected']).nullable()
      // Whether the rating counts and shows at all - an admin hides one after
      // a report, which also removes it from the vendor's aggregate.
      table.enum('status', ['visible', 'hidden']).notNullable().defaultTo('visible')
      // The vendor's one public reply, moderated like the body.
      table.text('vendor_reply').nullable()
      table.enum('vendor_reply_status', ['approved', 'pending_review', 'rejected']).nullable()
      table.timestamp('vendor_replied_at').nullable()
      table.enum('source', ['order', 'legacy']).notNullable().defaultTo('order')
      // Legacy imports: the old rating's id (idempotency) and how the old
      // app named the reviewer - the legacy customer and order aren't here.
      table.string('legacy_reference', 120).nullable().unique()
      table.string('reviewer_name', 120).nullable()
      // The legacy customer and order this came from, as references (those
      // records aren't in this system).
      table.json('legacy_details').nullable()
      // When it was given: now for new ratings, the original date for legacy ones.
      table.timestamp('rated_at').notNullable()
      table.timestamp('edited_at').nullable()

      table.timestamp('created_at')
      table.timestamp('updated_at')

      table.index(['vendor_id', 'status'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'customer_ratings'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      // A vendor's private rating of the customer after a delivered order
      // (the legacy customer_stars / customer_comment). Visible to staff and
      // that vendor only - never to the customer or other vendors. Low ratings
      // from several vendors open a moderation case.
      table
        .integer('order_id')
        .unsigned()
        .notNullable()
        .unique()
        .references('id')
        .inTable('orders')
        .onDelete('CASCADE')
      table
        .integer('vendor_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('vendors')
        .onDelete('CASCADE')
      table
        .integer('customer_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('customers')
        .onDelete('CASCADE')
      table.integer('stars').notNullable()
      table.text('note').nullable()

      table.timestamp('created_at')
      table.timestamp('updated_at')

      table.index(['customer_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

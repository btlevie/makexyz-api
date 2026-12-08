import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'orders'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.uuid('uuid').unique().notNullable()
      table.integer('quote_id').unsigned().references('id').inTable('quotes').onDelete('SET NULL')
      table.integer('vendor_id').unsigned().references('id').inTable('vendors').onDelete('SET NULL')
      table.integer('customer_id').unsigned().references('id').inTable('customers').onDelete('SET NULL')
      table.integer('project_id').unsigned().references('id').inTable('projects').onDelete('SET NULL')
      table.string('external_reference').nullable()
      table.string('order_number').notNullable()
      table.decimal('subtotal', 12, 2).notNullable()
      table.decimal('tax', 12, 2).notNullable()
      table.decimal('total', 12, 2).notNullable()
      table.enum('status', ['pending', 'paid', 'open', 'accepted', 'rejected', 'in_progress', 'ready_to_ship', 'shipped', 'delivered', 'refunded', 'cancelled']).notNullable().defaultTo('pending')
      // Set alongside the status transition (see shipment_tracking_service.ts).
      // delivered_at anchors the vendor payout timeline.
      table.timestamp('shipped_at').nullable()
      table.timestamp('delivered_at').nullable()
      // Rating-request emails sent after delivery (vendor_rating_service.ts) -
      // up to 3 (days 3, 7 and 14), making the daily job idempotent.
      table.integer('rating_request_count').notNullable().defaultTo(0)
      table.timestamp('rating_last_requested_at').nullable()

      table.timestamp('created_at')
      table.timestamp('updated_at')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
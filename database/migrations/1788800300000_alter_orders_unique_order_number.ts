import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Order numbers address the customer's order page (`/order/ORD-…`), so two
 * orders must never share one. generateOrderNumber() already avoids a taken
 * number; this index is the guarantee. Refuses to run, with the duplicates
 * named, rather than half-apply if any exist.
 */
export default class extends BaseSchema {
  protected tableName = 'orders'

  async up() {
    this.defer(async (db) => {
      const duplicates = await db
        .from(this.tableName)
        .select('order_number')
        .groupBy('order_number')
        .havingRaw('count(*) > 1')
      if (duplicates.length > 0) {
        throw new Error(
          `Duplicate order numbers must be fixed before adding the unique index: ${duplicates
            .map((row) => row.order_number)
            .join(', ')}`
        )
      }
    })
    this.schema.alterTable(this.tableName, (table) => {
      table.unique(['order_number'])
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropUnique(['order_number'])
    })
  }
}

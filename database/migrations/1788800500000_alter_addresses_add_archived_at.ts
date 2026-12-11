import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A customer's address book hides an archived address but keeps the row.
 *
 * Quotes, orders and shipments point at addresses with no ON DELETE action
 * (an order's tax and shipping label were worked out against that address),
 * so an address in use can't be deleted. Checkout saves every address it's
 * given, so most addresses end up in use. Deleting one from the address book
 * archives it instead, and editing where one ships to saves a new address and
 * archives the old (address_service.ts removeAddress / updateAddress).
 */
export default class extends BaseSchema {
  protected tableName = 'addresses'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.timestamp('archived_at').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('archived_at')
    })
  }
}

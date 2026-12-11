import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * What a customer sent when submitting an instant quote for review because a
 * part couldn't be priced instantly (e.g. SLA/SLS): the quantity they want of
 * each such part - quantities otherwise only live on quote lines, and these
 * parts have none yet - plus an optional note. Staff price from it
 * (AdminQuotesController#price). Shape: { submittedAt, quantities:
 * { [projectFileUuid]: n }, note }.
 */
export default class extends BaseSchema {
  protected tableName = 'quotes'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.jsonb('review_request').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('review_request')
    })
  }
}

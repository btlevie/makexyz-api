import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'quote_items'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.integer('quote_id').unsigned().references('id').inTable('quotes').onDelete('CASCADE')
      table.integer('project_file_id').unsigned().references('id').inTable('project_files').onDelete('SET NULL')
      table.string('item_type')
      table.text('description').nullable()
      // Manual quotes: an optional material for the line, and what the line
      // is. 'shipping' lines carry no commission and are taxed with the
      // shipping tax code; every instant-quote line is a 'part'.
      table
        .integer('material_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('materials')
        .onDelete('SET NULL')
      table.enum('line_kind', ['part', 'service', 'shipping']).notNullable().defaultTo('part')
      table.decimal('unit_price', 12, 2).notNullable()
      table.integer('quantity').notNullable()
      table.decimal('total', 12, 2).notNullable()
      table.timestamp('created_at')
      table.timestamp('updated_at')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
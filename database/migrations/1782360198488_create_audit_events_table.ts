import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'audit_events'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table
        .enum('entity_type', [
          'order',
          'project',
          'project_file',
          'quote',
          'payment',
          'refund',
          'vendor_payout',
          'vendor',
          'invitation',
          // Account-level events: role switches, account-wide suspension.
          'user',
          // Admin edits to runtime configuration (config_admin_service.ts).
          // Existing databases get these from 1788800700000_alter_audit_events_config_entity_types.
          'pricing_config',
          'production_time_config',
          'order_routing_config',
          'material',
          'material_color',
          'serviceable_country',
        ])
        .notNullable()
      table.integer('entity_id').unsigned().notNullable().index()
      table.enum('event_type', ['created', 'updated', 'deleted']).notNullable()
      table.json('payload').nullable()
      table.integer('user_id').unsigned().references('id').inTable('users').onDelete('SET NULL')

      table.timestamp('created_at')
      table.timestamp('updated_at')
      table.index(['entity_type', 'entity_id'], 'entity_type_entity_id_index')
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

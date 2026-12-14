import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Lets audit_events record admin edits to runtime configuration
 * (config_admin_service.ts). The create migration lists these types too, so a
 * fresh database already has them; this widens the check constraint on a
 * database that ran the create migration before they were added.
 *
 * Postgres only: knex's non-native enum is a CHECK constraint, which Postgres
 * names <table>_<column>_check. SQLite can't alter a constraint, and its
 * databases (tests) are always built fresh from the create migration.
 */
const TYPES = [
  'order',
  'project',
  'project_file',
  'quote',
  'payment',
  'refund',
  'vendor_payout',
  'vendor',
  'invitation',
  'user',
  'pricing_config',
  'production_time_config',
  'order_routing_config',
  'material',
  'material_color',
  'serviceable_country',
]
const PREVIOUS = TYPES.slice(0, 10)

export default class extends BaseSchema {
  protected tableName = 'audit_events'

  private async setTypes(types: string[]) {
    if (this.db.dialect.name !== 'postgres') return
    const list = types.map((type) => `'${type}'`).join(', ')
    this.defer(async (db) => {
      await db.rawQuery(
        'ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_entity_type_check'
      )
      await db.rawQuery(
        `ALTER TABLE audit_events ADD CONSTRAINT audit_events_entity_type_check CHECK (entity_type IN (${list}))`
      )
    })
  }

  async up() {
    await this.setTypes(TYPES)
  }

  async down() {
    await this.setTypes(PREVIOUS)
  }
}

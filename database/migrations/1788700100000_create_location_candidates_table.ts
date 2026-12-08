import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'location_candidates'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      table.uuid('uuid').unique().notNullable()
      // A searched place with no city page of its own but real demand - a
      // candidate for a new city page (city_page_candidate_service.ts). One
      // row per place: its locality's Google place ID when known, else its
      // city|state|country.
      table.string('place_key', 300).notNullable().unique()
      table.string('locality_place_id', 255).nullable()
      table.string('city').notNullable()
      table.string('state').nullable()
      table.string('country', 2).notNullable()
      // The indexable city page these searches snapped to, if any.
      table
        .integer('canonical_location_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('service_locations')
        .onDelete('SET NULL')
      table.integer('search_count').notNullable().defaultTo(0)
      table.integer('session_count').notNullable().defaultTo(0)
      // A few raw queries and the postal codes searched, for the digest and
      // for the new page's postal-code mapping.
      table.json('sample_queries').nullable()
      table.json('postal_codes').nullable()
      table
        .enum('status', ['new', 'notified', 'dismissed', 'actioned'])
        .notNullable()
        .defaultTo('new')
      table.timestamp('first_detected_at').notNullable()
      table.timestamp('last_seen_at').notNullable()
      // When admins were last emailed about it - re-reminded after 30 days.
      table.timestamp('notified_at').nullable()
      // The city page an admin created from it.
      table
        .integer('actioned_location_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('service_locations')
        .onDelete('SET NULL')

      table.timestamp('created_at')
      table.timestamp('updated_at')

      table.index(['status'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

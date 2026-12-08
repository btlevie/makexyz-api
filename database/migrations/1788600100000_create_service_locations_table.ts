import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'service_locations'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id')
      // A city page ("3D printers in Austin") - service_location_service.ts.
      // Stored by the city's Google place ID plus its postal codes
      // (service_location_postal_codes), never by coordinates.
      table.string('slug', 120).notNullable().unique()
      table.string('city').notNullable()
      table.string('state').nullable()
      table.string('country', 2).notNullable()
      // Null only for an imported page not yet geocoded.
      table.string('place_id', 255).nullable().unique()
      table.timestamp('place_id_refreshed_at').nullable()

      // Set by the city-page scoring job (docs/plans/manual_quotes.md, 2g).
      // A page that isn't indexable is served noindex and left out of
      // GET /v1/locations.
      table.boolean('is_indexable').notNullable().defaultTo(false)
      // Active vendors within 25 miles (the supply test).
      table.integer('nearby_vendor_count').notNullable().defaultTo(0)
      // 1 when the page passed the demand test at the last scoring, else 0
      // (city_page_scoring_service.ts).
      table.integer('search_demand').notNullable().defaultTo(0)
      // Search Console for the trailing window, as of gsc_checked_at. Null =
      // never fetched. Kept as-is when Search Console is unconfigured or the
      // call fails, so an outage never reads as "no demand".
      table.integer('gsc_clicks').nullable()
      table.integer('gsc_impressions').nullable()
      table.timestamp('gsc_checked_at').nullable()
      // Distinct first-party sessions (searches resolving here, outside
      // arrivals on the page) over the demand window.
      table.integer('first_party_sessions').notNullable().defaultTo(0)
      // Paid orders shipped to this city in the revenue window.
      table.integer('recent_orders').notNullable().defaultTo(0)
      // Up to 15 nearby non-indexable towns, shown as "Serving: ...".
      table.json('served_area_names').nullable()
      table.timestamp('scored_at').nullable()

      table.timestamp('created_at')
      table.timestamp('updated_at')

      table.index(['country', 'state', 'city'])
      table.index(['is_indexable'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}

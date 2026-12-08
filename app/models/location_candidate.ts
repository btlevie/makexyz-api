import { LocationCandidateSchema } from '#database/schema'
import { belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import ServiceLocation from '#models/service_location'

/** Postgres returns a parsed object for JSON columns, SQLite (tests) a string - same as ModerationEvaluation. */
const jsonColumn = {
  prepare: (value: unknown) =>
    value === null || value === undefined ? value : JSON.stringify(value),
  consume: (value: unknown) =>
    typeof value === 'string' ? (value === '' ? null : JSON.parse(value)) : (value ?? null),
}

/** A searched place with demand but no city page - see city_page_candidate_service.ts. */
export default class LocationCandidate extends LocationCandidateSchema {
  @column(jsonColumn)
  declare sampleQueries: string[] | null

  @column(jsonColumn)
  declare postalCodes: string[] | null

  @belongsTo(() => ServiceLocation, { foreignKey: 'canonicalLocationId' })
  declare canonicalLocation: BelongsTo<typeof ServiceLocation>

  @belongsTo(() => ServiceLocation, { foreignKey: 'actionedLocationId' })
  declare actionedLocation: BelongsTo<typeof ServiceLocation>
}

import { LegacyPayoutAccountSchema } from '#database/schema'
import { belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Vendor from '#models/vendor'

/**
 * A legacy vendor's payout details, keyed by email, waiting to be claimed when
 * that email accepts its vendor invitation - see legacy_payout_account_service.ts
 * and docs/plans/vendor_tax_and_agreement.md (section 6).
 */
export default class LegacyPayoutAccount extends LegacyPayoutAccountSchema {
  /** Postgres returns a real boolean, SQLite (tests) 0/1. */
  @column({ consume: (value: unknown) => Boolean(value) })
  declare stripePayoutsEnabled: boolean

  @belongsTo(() => Vendor)
  declare vendor: BelongsTo<typeof Vendor>
}

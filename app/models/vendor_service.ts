import { VendorServiceSchema } from '#database/schema'
import { belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import Vendor from '#models/vendor'

/** A non-printing service a vendor offers (design, scanning, CNC). */
export default class VendorService extends VendorServiceSchema {
  /** Postgres returns a real boolean, SQLite (tests) 0/1. */
  @column({ consume: (value: unknown) => Boolean(value) })
  declare active: boolean

  @belongsTo(() => Vendor)
  declare vendor: BelongsTo<typeof Vendor>

  @belongsTo(() => User, { foreignKey: 'reviewedById' })
  declare reviewedBy: BelongsTo<typeof User>

  /**
   * Shown in the directory and counted as offered: approved by an admin,
   * switched on by the vendor, and not turned off by an admin. Keep in sync
   * with listedServices() in vendor_profile_service.ts.
   */
  get isListed(): boolean {
    return this.status === 'approved' && this.active && this.adminDisabledAt === null
  }
}

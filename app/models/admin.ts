import { AdminSchema } from '#database/schema'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

/**
 * A user's admin grant. Active while revokedAt is null - see
 * identity_service.ts (resolveIsAdmin) and the admin route middleware.
 */
export default class Admin extends AdminSchema {
  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  get isActive() {
    return this.revokedAt === null
  }
}

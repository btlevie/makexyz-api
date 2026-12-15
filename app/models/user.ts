import { UserSchema } from '#database/schema'
import hash from '@adonisjs/core/services/hash'
import { compose } from '@adonisjs/core/helpers'
import { withAuthFinder } from '@adonisjs/auth/mixins/lucid'
import { type AccessToken, DbAccessTokensProvider } from '@adonisjs/auth/access_tokens'
import { DbRememberMeTokensProvider } from '@adonisjs/auth/session'
import { hasOne } from '@adonisjs/lucid/orm'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { HasOne } from '@adonisjs/lucid/types/relations'
import Admin from '#models/admin'
import Customer from '#models/customer'
import Vendor from '#models/vendor'

export default class User extends compose(UserSchema, withAuthFinder(hash)) {
  static accessTokens = DbAccessTokensProvider.forModel(User)
  declare currentAccessToken?: AccessToken

  static rememberMeTokens = DbRememberMeTokensProvider.forModel(User)

  // Identity comes from these records, not a role column: a customer row
  // makes a customer, a vendor row a vendor, an active admin row an admin.
  // A user may have several - see identity_service.ts.
  @hasOne(() => Customer)
  declare customer: HasOne<typeof Customer>

  @hasOne(() => Vendor)
  declare vendor: HasOne<typeof Vendor>

  @hasOne(() => Admin)
  declare admin: HasOne<typeof Admin>

  /**
   * Sign-in lookup (verifyCredentials). A deleted - archived - account isn't
   * found, so its sign-in fails exactly like a wrong password and doesn't
   * reveal that the account exists. Signing up again brings it back
   * (signup_service.ts).
   */
  static findForAuth<T extends LucidModel>(
    this: T,
    uids: string[],
    value: string
  ): Promise<InstanceType<T> | null> {
    return this.query()
      .whereNull('archived_at')
      .where((query) => uids.forEach((uid) => query.orWhere(uid, value)))
      .first() as Promise<InstanceType<T> | null>
  }

  get isArchived() {
    return this.archivedAt !== null && this.archivedAt !== undefined
  }

  get isSuspended() {
    return this.suspendedAt !== null && this.suspendedAt !== undefined
  }

  get initials() {
    const [first, last] = this.fullName ? this.fullName.split(' ') : this.email.split('@')
    if (first && last) {
      return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
    }
    return `${first.slice(0, 2)}`.toUpperCase()
  }
}

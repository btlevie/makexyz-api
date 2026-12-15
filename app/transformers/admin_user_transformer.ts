import type User from '#models/user'
import { BaseTransformer } from '@adonisjs/core/transformers'
import { identityFor } from '#services/identity_service'

/** A user account as admins see it: who it is, which records it holds, and its suspension. */
export default class AdminUserTransformer extends BaseTransformer<User> {
  async toObject() {
    const { customer, vendor, admin } = await identityFor(this.resource)
    return {
      ...this.pick(this.resource, ['uuid', 'email', 'fullName', 'createdAt']),
      suspendedAt: this.resource.suspendedAt,
      suspensionReason: this.resource.suspensionReason,
      // Set when the person deleted their account (account_archive_service.ts).
      archivedAt: this.resource.archivedAt,
      customerUuid: customer?.uuid ?? null,
      vendor: vendor ? { uuid: vendor.uuid, status: vendor.status } : null,
      isAdmin: !!admin,
    }
  }
}

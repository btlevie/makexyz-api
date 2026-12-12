import type { HttpContext } from '@adonisjs/core/http'
import type User from '#models/user'
import type Vendor from '#models/vendor'
import { BaseTransformer } from '@adonisjs/core/transformers'
import { getOnboardingSnapshot } from '#services/vendor_onboarding_service'
import {
  activeRole,
  availableRolesOf,
  defaultRoleOf,
  identityFor,
  loadIdentity,
} from '#services/identity_service'

/**
 * The signed-in user. Pass the request's ctx when it's the caller's own
 * profile, so `activeRole` reflects the session (identity_service.ts);
 * without it, activeRole is what a fresh sign-in would start in.
 */
export default class UserTransformer extends BaseTransformer<User> {
  constructor(
    user: User,
    private ctx: HttpContext | null = null
  ) {
    super(user)
  }

  async toObject() {
    const own = this.ctx?.auth.user?.id === this.resource.id
    const identity = own ? await loadIdentity(this.ctx!) : await identityFor(this.resource)

    return {
      ...this.pick(this.resource, [
        'id',
        'fullName',
        'email',
        'createdAt',
        'updatedAt',
        'initials',
      ]),
      emailVerified:
        this.resource.emailVerifiedAt !== null && this.resource.emailVerifiedAt !== undefined,
      suspended: this.resource.isSuspended,
      // The roles this account can act in, and the one this session is in -
      // the frontend shows a customer/vendor switch when there are two.
      availableRoles: availableRolesOf(identity),
      activeRole: own ? await activeRole(this.ctx!) : defaultRoleOf(identity),
      vendor: await this.vendorSummary(identity.vendor),
    }
  }

  /**
   * What the frontend needs to decide where to send a vendor after login - the
   * onboarding checklist, the "under review" page or the dashboard (see
   * docs/VENDOR_ONBOARDING.md). Null for users with no Vendor record.
   */
  private async vendorSummary(vendor: Vendor | null) {
    if (!vendor) {
      return null
    }
    const { onboardingComplete } = await getOnboardingSnapshot(vendor)
    return { uuid: vendor.uuid, status: vendor.status, onboardingComplete }
  }
}

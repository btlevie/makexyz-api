/**
 * Account-wide suspension. A user is one account whatever roles they hold,
 * so suspending them covers both: their Vendor record (if any) is suspended
 * too - it can finish orders already accepted but takes no new work, see
 * docs/VENDOR_ONBOARDING.md - and as a customer they can't pay, request
 * quotes, start inquiries or claim guest history (identity_service.ts
 * #assertAccountActive and its callers). They can still sign in and see their
 * own orders. Messaging sanctions follow the user separately
 * (messaging_risk_service.ts#effectiveTrustTier).
 */
import { DateTime } from 'luxon'
import AuditEvent from '#models/audit_event'
import type User from '#models/user'
import Vendor from '#models/vendor'
import { reinstateVendor, suspendVendor } from '#services/vendor_onboarding_service'

export class AccountSuspensionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountSuspensionError'
  }
}

async function audit(user: User, adminUserId: number, action: string, extra = {}) {
  await AuditEvent.create({
    entityType: 'user',
    entityId: user.id,
    eventType: 'updated',
    userId: adminUserId,
    payload: { action, userUuid: user.uuid, ...extra },
  })
}

/** Suspends the account and, if active, its Vendor record. */
export async function suspendUser(user: User, reason: string, adminUserId: number) {
  if (user.isSuspended) {
    throw new AccountSuspensionError('This account is already suspended')
  }
  user.merge({ suspendedAt: DateTime.now(), suspensionReason: reason })
  await user.save()

  const vendor = await Vendor.findBy('userId', user.id)
  if (vendor?.status === 'active') {
    await suspendVendor(vendor, reason, adminUserId)
  }
  await audit(user, adminUserId, 'account_suspended', { reason })
  return user
}

/** Lifts the account suspension and reinstates a suspended Vendor record. */
export async function reinstateUser(user: User, adminUserId: number) {
  if (!user.isSuspended) {
    throw new AccountSuspensionError('This account is not suspended')
  }
  user.merge({ suspendedAt: null, suspensionReason: null })
  await user.save()

  const vendor = await Vendor.findBy('userId', user.id)
  if (vendor?.status === 'suspended') {
    await reinstateVendor(vendor, adminUserId)
  }
  await audit(user, adminUserId, 'account_reinstated')
  return user
}

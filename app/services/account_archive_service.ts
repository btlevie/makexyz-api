/**
 * Deleting a customer account - which archives it, since orders, payments,
 * ratings and conversations point at these rows and must be kept.
 *
 * - The customer side is always archived (`customers.archived_at`):
 *   identity_service then treats the user as having no customer record.
 * - The login itself (`users.archived_at`) is archived only when the customer
 *   side was all it had. A vendor or admin keeps their login and their other
 *   side - only the customer part goes. An archived user can't sign in, their
 *   tokens are deleted, and any session still holding them is dropped on its
 *   next request (SilentAuthMiddleware).
 *
 * Refused while any order is still open (not delivered, refunded or
 * cancelled): vendors, shipping and refunds still need a live customer.
 *
 * Signing up again with the same email reactivates both rows once the
 * emailed link is confirmed (signup_service.ts), so only the mailbox owner
 * can bring the history back. A vendor gets their customer side back by
 * linking guest orders (GuestClaimsController#confirm).
 */
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import Admin from '#models/admin'
import AuditEvent from '#models/audit_event'
import type Customer from '#models/customer'
import Order from '#models/order'
import type User from '#models/user'
import Vendor from '#models/vendor'

/** Order statuses an account can be deleted with - everything else is still in flight. */
const FINISHED_ORDER_STATUSES = ['delivered', 'refunded', 'cancelled'] as const

export class OpenOrdersError extends Error {
  constructor(readonly orderNumbers: string[]) {
    super('Your account can be deleted once your open orders are delivered or cancelled')
    this.name = 'OpenOrdersError'
  }
}

export interface ArchiveResult {
  /** True when the whole login was archived (the person is signed out). */
  userArchived: boolean
}

/** Order numbers of the customer's orders still in flight. */
export async function openOrderNumbers(customer: Customer): Promise<string[]> {
  const orders = await Order.query()
    .where('customerId', customer.id)
    .whereNotIn('status', [...FINISHED_ORDER_STATUSES])
    .orderBy('id', 'asc')
    .select('orderNumber')
  return orders.map((order) => order.orderNumber)
}

/**
 * Archives `customer` (the user's active customer record) and, when the user
 * has no vendor or active admin record, the user too - deleting their access
 * and remember-me tokens. Throws OpenOrdersError if any order is still open.
 * Ending the current session is the caller's job.
 */
export async function archiveCustomerAccount(
  user: User,
  customer: Customer
): Promise<ArchiveResult> {
  const open = await openOrderNumbers(customer)
  if (open.length) {
    throw new OpenOrdersError(open)
  }

  const [vendor, admin] = await Promise.all([
    Vendor.findBy('userId', user.id),
    Admin.query().where('userId', user.id).whereNull('revokedAt').first(),
  ])
  const archiveUser = !vendor && !admin
  const now = DateTime.now()

  await db.transaction(async (trx) => {
    customer.useTransaction(trx)
    customer.merge({ archivedAt: now, marketingOptIn: false, marketingOptInUpdatedAt: now })
    await customer.save()

    if (archiveUser) {
      user.useTransaction(trx)
      user.archivedAt = now
      await user.save()
      await trx.from('auth_access_tokens').where('tokenable_id', user.id).delete()
      await trx.from('remember_me_tokens').where('tokenable_id', user.id).delete()
    }

    await AuditEvent.create(
      {
        entityType: 'user',
        entityId: user.id,
        eventType: 'updated',
        userId: user.id,
        payload: {
          action: 'account_deleted',
          userUuid: user.uuid,
          customerUuid: customer.uuid,
          userArchived: archiveUser,
        },
      },
      { client: trx }
    )
  })

  return { userArchived: archiveUser }
}

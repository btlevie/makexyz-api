/**
 * Who a user is. Identity comes from records, not a role column:
 *
 * - a **customer** has a `customers` row that isn't archived (created
 *   lazily - signup and the first upload/inquiry/claim create it; deleting
 *   the account archives it, see account_archive_service.ts);
 * - a **vendor** has a `vendors` row (created by accepting a vendor
 *   invitation);
 * - an **admin** has an active `admins` row (revokedAt null).
 *
 * One user may be both customer and vendor, but a session acts in one
 * **role** at a time: the active role (`customer` | `vendor`) lives in the
 * session, is switched explicitly (PUT /v1/account/role), and is re-checked
 * against the user's records on every request - the session never grants
 * anything the records don't. Admin is not a switchable role; it comes from
 * the admins record whatever the active role.
 *
 * Results are cached per request (a WeakMap keyed by the HttpContext), so
 * each lookup runs once.
 */
import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Admin from '#models/admin'
import Customer from '#models/customer'
import User from '#models/user'
import Vendor from '#models/vendor'

export type AccountRole = 'customer' | 'vendor'
export const ACCOUNT_ROLES: readonly AccountRole[] = ['customer', 'vendor'] as const

/** Where the session keeps its active role. */
export const ACTIVE_ROLE_SESSION_KEY = 'activeRole'
const SESSION_KEY = ACTIVE_ROLE_SESSION_KEY

export interface Identity {
  customer: Customer | null
  vendor: Vendor | null
  /** Only an active (unrevoked) admin row - a revoked one reads as null. */
  admin: Admin | null
}

const NO_IDENTITY: Identity = { customer: null, vendor: null, admin: null }

interface RequestState {
  userId: number
  identity?: Promise<Identity>
  /** Set by resolveIsAdmin (and so by the admin middleware); read synchronously by isAdmin(). */
  isAdmin?: boolean
}

const states = new WeakMap<HttpContext, RequestState>()

function stateFor(ctx: HttpContext, user: User): RequestState {
  const existing = states.get(ctx)
  // A login mid-request (signup, invitation accept) changes the user - start over.
  if (existing && existing.userId === user.id) return existing
  const fresh: RequestState = { userId: user.id }
  states.set(ctx, fresh)
  return fresh
}

/**
 * The user's customer record, unless it's archived (a deleted customer
 * account). Use this - not Customer.findBy('userId') - wherever "the user's
 * customer" is meant.
 */
export function activeCustomerOf(userId: number, trx?: TransactionClientContract) {
  return Customer.query(trx ? { client: trx } : {})
    .where('userId', userId)
    .whereNull('archivedAt')
    .first()
}

/**
 * The user's customer record, creating it on first use. An archived one is
 * brought back rather than duplicated - the user is acting as a customer
 * again (a vendor buying, or linking guest orders), and their earlier
 * history comes with it.
 */
export async function ensureCustomerFor(user: User): Promise<Customer> {
  const existing = await Customer.query()
    .where('userId', user.id)
    .orderByRaw('archived_at is null desc')
    .orderBy('id', 'desc')
    .first()
  if (!existing) {
    return Customer.create({ userId: user.id, uuid: string.uuid() })
  }
  if (existing.archivedAt) {
    existing.archivedAt = null
    await existing.save()
  }
  return existing
}

/** The user's records, straight from the database (no request cache). */
export async function identityFor(user: User): Promise<Identity> {
  const [customer, vendor, admin] = await Promise.all([
    activeCustomerOf(user.id),
    Vendor.findBy('userId', user.id),
    Admin.query().where('userId', user.id).whereNull('revokedAt').first(),
  ])
  return { customer, vendor, admin }
}

/** The signed-in user's records, cached for the request. No user = no records. */
export async function loadIdentity(ctx: HttpContext): Promise<Identity> {
  const user = ctx.auth.user
  if (!user) return NO_IDENTITY
  const state = stateFor(ctx, user)
  state.identity ??= identityFor(user)
  return state.identity
}

/** Drops the request cache - after creating a Customer/Vendor/Admin row mid-request. */
export function forgetIdentity(ctx: HttpContext) {
  states.delete(ctx)
}

/* ------------------------------------------------------------------------ */
/* Active role                                                                */
/* ------------------------------------------------------------------------ */

export class RoleNotAvailableError extends Error {
  constructor(readonly role: AccountRole) {
    super(`This account has no ${role} profile`)
    this.name = 'RoleNotAvailableError'
  }
}

/**
 * The roles this user may act in - one per record they have, so a user can
 * switch only once they have both a Customer and a Vendor row. A vendor-only
 * user gets their customer side by linking orders placed under their email
 * (guest_claim_service.ts), which creates the Customer row. A user with
 * neither (a new account, an admin) is a customer, the side with no powers.
 */
export function availableRolesOf(identity: Identity): AccountRole[] {
  if (identity.vendor && identity.customer) return ['customer', 'vendor']
  if (identity.vendor) return ['vendor']
  return ['customer']
}

/**
 * The role a session starts in when none is chosen: vendor for a vendor with
 * no customer profile, otherwise customer - the side with no vendor powers.
 */
export function defaultRoleOf(identity: Identity): AccountRole {
  return identity.vendor && !identity.customer ? 'vendor' : 'customer'
}

function sessionOf(ctx: HttpContext) {
  // The session middleware runs on every routed request; guard anyway so a
  // context without one (e.g. a test calling a service) falls back to the default.
  return (ctx as { session?: HttpContext['session'] }).session
}

/**
 * The role the signed-in user is acting in, or null when nobody is signed in.
 * The stored choice only counts while the records still allow it (a stored
 * `vendor` without a Vendor row falls back to the default).
 */
export async function activeRole(ctx: HttpContext): Promise<AccountRole | null> {
  if (!ctx.auth.user) return null
  const identity = await loadIdentity(ctx)
  const stored = sessionOf(ctx)?.get(SESSION_KEY) as AccountRole | undefined
  if (stored === 'vendor' && identity.vendor) return 'vendor'
  if (stored === 'customer' && availableRolesOf(identity).includes('customer')) return 'customer'
  return defaultRoleOf(identity)
}

/**
 * The user's Customer row while the session acts as a customer, else null -
 * what customer-owned routes use, so a session in the vendor role never
 * reaches the user's buyer side.
 */
export async function actingCustomer(ctx: HttpContext): Promise<Customer | null> {
  if ((await activeRole(ctx)) !== 'customer') return null
  const { customer } = await loadIdentity(ctx)
  return customer
}

/** The user's Vendor row while the session acts as a vendor, else null. */
export async function actingVendor(ctx: HttpContext): Promise<Vendor | null> {
  if ((await activeRole(ctx)) !== 'vendor') return null
  const { vendor } = await loadIdentity(ctx)
  return vendor
}

/**
 * Stores the session's active role - on sign-in (role omitted = the default)
 * and on an explicit switch. Throws RoleNotAvailableError for a role the
 * user has no record for (availableRolesOf).
 */
export async function setActiveRole(ctx: HttpContext, role?: AccountRole | null) {
  const identity = await loadIdentity(ctx)
  const chosen = role ?? defaultRoleOf(identity)
  if (!availableRolesOf(identity).includes(chosen)) {
    throw new RoleNotAvailableError(chosen)
  }
  sessionOf(ctx)?.put(SESSION_KEY, chosen)
  return chosen
}

/** Clears the stored role (logout). */
export function clearActiveRole(ctx: HttpContext) {
  sessionOf(ctx)?.forget(SESSION_KEY)
}

/* ------------------------------------------------------------------------ */
/* Admins                                                                     */
/* ------------------------------------------------------------------------ */

/**
 * Where the session records that it was started by Google sign-in on the
 * admin portal (admin_auth_controller.ts): the id of the user who signed in.
 * Admin powers need it - a password session never has them, even for a user
 * with an admins row, who can still use it as a customer or vendor.
 */
export const ADMIN_AUTH_SESSION_KEY = 'adminAuthUserId'

/** Marks the session as an admin-portal Google sign-in for `user` (call after login). */
export function markAdminAuth(ctx: HttpContext, user: User) {
  sessionOf(ctx)?.put(ADMIN_AUTH_SESSION_KEY, user.id)
  forgetIdentity(ctx)
}

/** Clears the admin-portal sign-in (logout, or a password sign-in in the same session). */
export function clearAdminAuth(ctx: HttpContext) {
  sessionOf(ctx)?.forget(ADMIN_AUTH_SESSION_KEY)
  forgetIdentity(ctx)
}

/**
 * Whether this session was started by Google sign-in on the admin portal as
 * the user now signed in. Bound to the user id, so a later sign-in as
 * someone else in the same session doesn't inherit it.
 */
function hasAdminAuth(ctx: HttpContext, user: User): boolean {
  const stored = sessionOf(ctx)?.get(ADMIN_AUTH_SESSION_KEY)
  return stored !== undefined && stored !== null && Number(stored) === user.id
}

/**
 * Whether the caller has admin powers: an active admins row AND a session
 * started by admin-portal Google sign-in (hasAdminAuth). Every admin check
 * goes through here - the admin route group, project reach, messaging,
 * transmit - so a password session never gets admin powers anywhere. Caches
 * the answer on the request so isAdmin() (project_grant_service.ts) can read
 * it synchronously - the admin route middleware calls this once per request.
 */
export async function resolveIsAdmin(ctx: HttpContext): Promise<boolean> {
  const user = ctx.auth.user
  if (!user) return false
  const state = stateFor(ctx, user)
  if (state.isAdmin === undefined) {
    if (!hasAdminAuth(ctx, user)) {
      state.isAdmin = false
    } else {
      const { admin } = await loadIdentity(ctx)
      state.isAdmin = !!admin
    }
  }
  return state.isAdmin
}

/** The cached admin answer - false unless resolveIsAdmin ran this request (fails closed). */
export function cachedIsAdmin(ctx: HttpContext): boolean {
  const user = ctx.auth.user
  if (!user) return false
  const state = states.get(ctx)
  return !!state && state.userId === user.id && state.isAdmin === true
}

/** Every active admin - for admin notification emails. */
export function activeAdminUsers(): Promise<User[]> {
  return User.query().whereHas('admin', (query) => query.whereNull('revokedAt'))
}

/* ------------------------------------------------------------------------ */
/* Same-party and suspension checks                                           */
/* ------------------------------------------------------------------------ */

/** Emails are compared trimmed + lowercased (same as invitation_service#normalizeEmail). */
function normalized(email: string | null | undefined) {
  return email ? email.trim().toLowerCase() : null
}

/**
 * True when an order's (or project's / conversation's) customer and a vendor
 * are the same person - a user must never fulfil, rate or quote their own
 * order. Matches when:
 *
 * - the customer is an account customer whose user owns the vendor, or
 * - the customer is a guest (no user) whose email is the vendor user's email.
 *   Users can't change their email, so a guest order later claimed into the
 *   vendor's own account is caught here too.
 *
 * Known limit: a vendor checking out as a guest under an unrelated email
 * can't be linked by this check - that's for payment-risk and payout-hold
 * controls, not identity.
 */
export async function isSameParty(
  input: {
    customerId: number | null | undefined
    vendor: Vendor | null | undefined
  },
  trx?: TransactionClientContract
): Promise<boolean> {
  const { customerId, vendor } = input
  if (!customerId || !vendor || !vendor.userId) return false
  // Inside a caller's transaction, read through it (SQLite has one connection).
  const options = trx ? { client: trx } : undefined
  const customer = await Customer.find(customerId, options)
  if (!customer) return false
  if (customer.userId !== null) return customer.userId === vendor.userId
  const vendorUser = await User.find(vendor.userId, options)
  const guestEmail = normalized(customer.email)
  return !!guestEmail && guestEmail === normalized(vendorUser?.email)
}

/** Same check by vendor id, for callers holding only the id. */
export async function isSamePartyById(
  input: {
    customerId: number | null | undefined
    vendorId: number | null | undefined
  },
  trx?: TransactionClientContract
): Promise<boolean> {
  if (!input.customerId || !input.vendorId) return false
  const vendor = await Vendor.find(input.vendorId, trx ? { client: trx } : undefined)
  return isSameParty({ customerId: input.customerId, vendor }, trx)
}

export class AccountSuspendedError extends Error {
  readonly code = 'account_suspended'
  constructor() {
    super('This account is suspended. Please contact MakeXYZ support.')
    this.name = 'AccountSuspendedError'
  }
}

/**
 * Suspension is account-wide (account_suspension_service.ts): it blocks new
 * customer activity whatever the active role. Throws AccountSuspendedError.
 */
export function assertAccountActive(user: User | null | undefined) {
  if (user?.isSuspended) {
    throw new AccountSuspendedError()
  }
}

/** Whether the customer belongs to a suspended account (guest customers never are). */
export async function isCustomerSuspended(customerId: number | null | undefined) {
  if (!customerId) return false
  const customer = await Customer.find(customerId)
  if (!customer?.userId) return false
  const user = await User.find(customer.userId)
  return !!user?.isSuspended
}

/**
 * Every messaging principal a user has - their Customer and Vendor rows - so
 * a messaging sanction on one follows the user to the other.
 */
export async function principalsForUser(
  userId: number
): Promise<Array<{ customerId: number } | { vendorId: number }>> {
  const [customer, vendor] = await Promise.all([
    Customer.findBy('userId', userId),
    Vendor.findBy('userId', userId),
  ])
  const principals: Array<{ customerId: number } | { vendorId: number }> = []
  if (customer) principals.push({ customerId: customer.id })
  if (vendor) principals.push({ vendorId: vendor.id })
  return principals
}

/** The user behind a messaging principal, if any (guest customers have none). */
export async function userIdForPrincipal(principal: {
  customerId?: number | null
  vendorId?: number | null
}): Promise<number | null> {
  const owner = principal.customerId
    ? await Customer.find(principal.customerId)
    : principal.vendorId
      ? await Vendor.find(principal.vendorId)
      : null
  return owner?.userId ?? null
}

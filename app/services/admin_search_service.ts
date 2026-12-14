/**
 * Finding orders and users for the admin portal. Searches are
 * case-insensitive substring matches (lower(...) LIKE, which works the same
 * on Postgres and SQLite), with the user's text escaped so `%` and `_` match
 * literally.
 */
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import Order from '#models/order'
import User from '#models/user'
import type { ORDER_STATUSES } from '#validators/admin_search'

export const DEFAULT_PER_PAGE = 25

/** `%text%` for `LIKE ? ESCAPE '\'`, lowercased. */
export function likePattern(text: string): string {
  return `%${text.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

function whereLowerLike(
  query: ModelQueryBuilderContract<any>,
  column: string,
  pattern: string,
  or = false
) {
  const sql = `lower(${column}) like ? escape '\\'`
  return or ? query.orWhereRaw(sql, [pattern]) : query.whereRaw(sql, [pattern])
}

export async function listOrders(input: {
  status?: (typeof ORDER_STATUSES)[number]
  q?: string
  page?: number
  perPage?: number
}) {
  const query = Order.query()
    .preload('customer', (c) => c.preload('user'))
    .preload('vendor')
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')

  if (input.status) query.where('status', input.status)

  if (input.q) {
    const pattern = likePattern(input.q)
    const prefix = `${input.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    query.where((q) => {
      whereLowerLike(q, 'order_number', pattern)
      // uuid is a real uuid column on Postgres (no lower()); cast it, and match it lowercased.
      q.orWhereRaw(`cast(uuid as text) like ? escape '\\'`, [prefix])
      q.orWhereHas('customer', (c) => {
        whereLowerLike(c, 'email', pattern)
        c.orWhereHas('user', (u) => whereLowerLike(u, 'email', pattern))
      })
      q.orWhereHas('vendor', (v) => {
        whereLowerLike(v, 'display_name', pattern)
        whereLowerLike(v, 'legal_name', pattern, true)
      })
    })
  }

  return query.paginate(input.page ?? 1, input.perPage ?? DEFAULT_PER_PAGE)
}

/** One order with what AdminOrderDetailTransformer needs, or null. */
export async function findOrderForAdmin(uuid: string) {
  return Order.query()
    .where('uuid', uuid)
    .preload('customer', (c) => c.preload('user'))
    .preload('vendor')
    .preload('quote')
    .preload('items', (i) => i.preload('projectFile').orderBy('id', 'asc'))
    .first()
}

export async function listUsers(input: { q?: string; page?: number; perPage?: number }) {
  const query = User.query().orderBy('createdAt', 'desc').orderBy('id', 'desc')
  if (input.q) {
    const pattern = likePattern(input.q)
    query.where((q) => {
      whereLowerLike(q, 'email', pattern)
      whereLowerLike(q, 'full_name', pattern, true)
    })
  }
  return query.paginate(input.page ?? 1, input.perPage ?? DEFAULT_PER_PAGE)
}

/** The orders a user placed as a customer, newest first. */
export async function ordersForUser(user: User, limit = 50) {
  return Order.query()
    .whereHas('customer', (c) => c.where('userId', user.id))
    .preload('customer', (c) => c.preload('user'))
    .preload('vendor')
    .orderBy('createdAt', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
}

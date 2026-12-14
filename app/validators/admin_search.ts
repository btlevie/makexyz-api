import vine from '@vinejs/vine'
import type Order from '#models/order'

export const ORDER_STATUSES = [
  'pending',
  'paid',
  'open',
  'accepted',
  'rejected',
  'in_progress',
  'ready_to_ship',
  'shipped',
  'delivered',
  'refunded',
  'cancelled',
] as const satisfies readonly Order['status'][]

const page = () => vine.number().withoutDecimals().min(1).max(10_000).optional()
const perPage = () => vine.number().withoutDecimals().min(1).max(100).optional()
const search = () => vine.string().trim().minLength(1).maxLength(200).optional()

/** GET /v1/admin/orders */
export const adminListOrdersValidator = vine.create({
  status: vine.enum(ORDER_STATUSES).optional(),
  /** Order number, order ID prefix, customer email, or vendor name. */
  q: search(),
  page: page(),
  perPage: perPage(),
})

/** GET /v1/admin/users */
export const adminListUsersValidator = vine.create({
  /** Email or name. */
  q: search(),
  page: page(),
  perPage: perPage(),
})

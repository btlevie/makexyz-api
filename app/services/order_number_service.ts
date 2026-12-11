import string from '@adonisjs/core/helpers/string'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Order from '#models/order'

const MAX_ATTEMPTS = 5

/** A new order number in the `ORD-XXXXXXXXXX` format. */
function candidate(): string {
  return `ORD-${string.generateRandom(10).toUpperCase()}`
}

/**
 * An order number no other order has. It addresses the customer's order page
 * (`/order/ORD-…`), so it must be unique: a taken number is skipped, and the
 * unique index on orders.order_number covers the near-impossible race.
 */
export async function generateOrderNumber(trx?: TransactionClientContract): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const orderNumber = candidate()
    const taken = await Order.query(trx ? { client: trx } : {})
      .where('orderNumber', orderNumber)
      .first()
    if (!taken) return orderNumber
  }
  throw new Error('Could not generate a unique order number')
}

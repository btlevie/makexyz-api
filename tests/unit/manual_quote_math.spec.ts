import { test } from '@japa/runner'
import {
  commissionRate,
  computeTotals,
  expectedPayoutCents,
  expiryDays,
  outlierReasons,
  type LineInput,
} from '#services/manual_quote_service'

type Line = Pick<LineInput, 'lineKind' | 'quantity' | 'unitPrice'>

const part = (quantity: number, unitPrice: string): Line => ({
  lineKind: 'part',
  quantity,
  unitPrice,
})
const service = (unitPrice: string): Line => ({ lineKind: 'service', quantity: 1, unitPrice })
const shipping = (unitPrice: string): Line => ({ lineKind: 'shipping', quantity: 1, unitPrice })

test.group('Manual quote math', () => {
  test('totals are integer cents: subtotal is parts and services, shipping is separate', ({
    assert,
  }) => {
    const totals = computeTotals([
      part(3, '0.10'),
      part(2, '12.50'),
      service('40.00'),
      shipping('15.00'),
    ])
    assert.deepEqual(
      totals.lines.map((line) => line.totalCents),
      [30, 2500, 4000, 1500]
    )
    assert.equal(totals.subtotalCents, 6530)
    assert.equal(totals.shippingCents, 1500)
    assert.equal(totals.totalCents, 8030)
  })

  test('the payout takes commission off each part/service line once and none off shipping', ({
    assert,
  }) => {
    const { lines } = computeTotals([part(1, '0.33'), part(1, '0.33'), shipping('9.99')])
    // 33c x 0.85 = 28.05 -> 28 per line, rounded per line (not 66 x 0.85 = 56.1 -> 56).
    assert.equal(expectedPayoutCents(lines, '15.00'), 28 + 28 + 999)
    // $0 shipping (pickup) is fine.
    assert.equal(
      expectedPayoutCents(computeTotals([service('100.00'), shipping('0.00')]).lines, '15.00'),
      8500
    )
  })

  test('expiry defaults to 30 days and is clamped to 1..90', ({ assert }) => {
    assert.equal(expiryDays(undefined), 30)
    assert.equal(expiryDays(null), 30)
    assert.equal(expiryDays(10), 10)
    assert.equal(expiryDays(365), 90)
    assert.equal(expiryDays(-3), 1)
  })

  test('the commission rate falls back to the default, never zero', ({ assert }) => {
    assert.match(commissionRate(), /^\d{1,2}\.\d{2}$/)
    assert.isAbove(Number(commissionRate()), 0)
  })

  test('outliers: ceiling, bulk price floor, shipping share, revision jump', ({ assert }) => {
    assert.deepEqual(outlierReasons([part(1, '100.00'), shipping('10.00')], null), [])
    assert.include(
      outlierReasons([part(1, '30000.00'), shipping('0.00')], null),
      'total_above_ceiling'
    )
    assert.include(
      outlierReasons([part(5000, '0.01'), shipping('5.00')], null),
      'bulk_unit_price_below_floor'
    )
    // The same low price on a small run is just a cheap part.
    assert.notInclude(
      outlierReasons([part(10, '0.01'), shipping('0.00')], null),
      'bulk_unit_price_below_floor'
    )
    assert.include(
      outlierReasons([part(1, '10.00'), shipping('8.00')], null),
      'shipping_share_high'
    )
    assert.include(outlierReasons([part(1, '1000.00'), shipping('0.00')], 10000), 'revision_jump')
    assert.include(outlierReasons([part(1, '1.00'), shipping('0.00')], 100000), 'revision_jump')
    assert.notInclude(outlierReasons([part(1, '150.00'), shipping('0.00')], 10000), 'revision_jump')
  })
})

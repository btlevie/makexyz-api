/**
 * Order routing: preferred-vendor queue -> open queue.
 *
 * All vendors preferred for an order's required technologies see it
 * simultaneously during the preferred window (first to accept wins, no
 * priority ordering between them). If no vendor is preferred across every
 * required technology, an order skips the preferred stage entirely. Once the
 * window closes, the order opens to every capability-matching vendor,
 * preferred ones included - a superset, not a fallback that excludes them.
 *
 * There is deliberately no in-code fallback configuration - same reasoning as
 * pricing_config_service/production_time_service: silently defaulting the
 * routing window is worse than refusing to route.
 */
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import Order from '#models/order'
import type Vendor from '#models/vendor'
import { isSameParty } from '#services/identity_service'
import OrderRoutingConfig from '#models/order_routing_config'

export class OrderRoutingConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OrderRoutingConfigurationError'
  }
}

export type ResolvedOrderRoutingConfig = {
  id: number
  version: number
  preferredWindowHours: number
}

export async function getActiveOrderRoutingConfig(): Promise<ResolvedOrderRoutingConfig> {
  const active = await OrderRoutingConfig.query().where('isActive', true)

  if (active.length === 0) {
    throw new OrderRoutingConfigurationError(
      'No active order-routing configuration found. Seed or activate one before routing orders.'
    )
  }
  if (active.length > 1) {
    const ids = active.map((config) => config.id).join(', ')
    throw new OrderRoutingConfigurationError(
      `Expected exactly one active order-routing configuration, found ${active.length} (ids: ${ids}).`
    )
  }

  return resolveOrderRoutingConfig(active[0])
}

/** One configuration, checked: the active one or a draft an admin is editing. */
export function resolveOrderRoutingConfig(config: OrderRoutingConfig): ResolvedOrderRoutingConfig {
  const label = config.isActive
    ? 'Active order-routing configuration'
    : 'Order-routing configuration'
  if (!Number.isFinite(config.preferredWindowHours) || config.preferredWindowHours <= 0) {
    throw new OrderRoutingConfigurationError(
      `${label} ${config.id} (version ${config.version}) has an invalid preferredWindowHours (${config.preferredWindowHours})`
    )
  }

  return {
    id: config.id,
    version: config.version,
    preferredWindowHours: config.preferredWindowHours,
  }
}

/** The distinct set of technologies an order needs a vendor to fulfill. */
export async function getRequiredTechnologies(order: Order): Promise<string[]> {
  await order.load('items', (query) => query.preload('projectFile'))
  const technologies = new Set<string>()
  for (const item of order.items) {
    // A file with no technology (a manual project's file) requires none.
    if (item.projectFile?.technology) {
      technologies.add(item.projectFile.technology)
    }
  }
  return [...technologies]
}

/**
 * The capability rows that count for routing: approved capabilities of active
 * vendors only. A vendor still onboarding, awaiting review or suspended - or
 * a capability still requested/rejected - never makes an order routable or a
 * quote fulfillable (see docs/VENDOR_ONBOARDING.md). Columns are qualified
 * because vendors has its own `status`.
 */
function liveCapabilities() {
  return db
    .from('vendor_technology_capabilities')
    .join('vendors', 'vendors.id', 'vendor_technology_capabilities.vendor_id')
    .where('vendors.status', 'active')
    .where('vendor_technology_capabilities.status', 'approved')
}

/**
 * Whether any single vendor is preferred across every one of the given
 * technologies - it has to be one vendor able to fulfill the whole order, not
 * different preferred vendors for different lines.
 */
async function hasFullyPreferredVendor(requiredTechnologies: string[]): Promise<boolean> {
  if (requiredTechnologies.length === 0) {
    return false
  }

  const rows = await liveCapabilities()
    .whereIn('vendor_technology_capabilities.technology', requiredTechnologies)
    .where('vendor_technology_capabilities.is_preferred', true)
    .groupBy('vendor_technology_capabilities.vendor_id')
    .havingRaw('count(distinct vendor_technology_capabilities.technology) = ?', [
      requiredTechnologies.length,
    ])
    .select('vendor_technology_capabilities.vendor_id')

  return rows.length > 0
}

/**
 * Whether ANY single vendor (preferred or not) covers every one of the given
 * technologies - "is this fulfillable at all," used both to flag a quote for
 * review before checkout and as a routing-time safety net (see
 * routeNewOrder below). Deliberately NOT filtered by is_preferred - this is
 * the one line that matters most to get right, since it's otherwise a
 * near-copy of hasFullyPreferredVendor. A quote/order fulfillable only by a
 * non-preferred vendor is completely normal and must not be flagged.
 *
 * Only active vendors' approved capabilities count (liveCapabilities) - a
 * vendor mid-onboarding can't make a quote look fulfillable.
 */
export async function hasAnyCapableVendor(requiredTechnologies: string[]): Promise<boolean> {
  if (requiredTechnologies.length === 0) {
    return false
  }

  const rows = await liveCapabilities()
    .whereIn('vendor_technology_capabilities.technology', requiredTechnologies)
    .groupBy('vendor_technology_capabilities.vendor_id')
    .havingRaw('count(distinct vendor_technology_capabilities.technology) = ?', [
      requiredTechnologies.length,
    ])
    .select('vendor_technology_capabilities.vendor_id')

  return rows.length > 0
}

/**
 * Sets routing_stage/routing_expires_at on a freshly-created order. Call this
 * once, right after order creation.
 *
 * The unfulfillable check here is a defensive safety net, not the primary
 * mechanism - that's the quote-review workflow in quote_generation_service.ts,
 * which normally catches this well before checkout. This just guards against
 * a vendor's capabilities changing in the window between quote-accept and
 * order-routing, so a truly stuck order is at least visible/queryable
 * instead of sitting in 'open' invisibly forever.
 */
export async function routeNewOrder(order: Order): Promise<void> {
  const requiredTechnologies = await getRequiredTechnologies(order)

  if (!(await hasAnyCapableVendor(requiredTechnologies))) {
    order.routingStage = 'unfulfillable'
    order.routingExpiresAt = null
    await order.save()
    return
  }

  const isPreferredEligible = await hasFullyPreferredVendor(requiredTechnologies)

  if (isPreferredEligible) {
    const config = await getActiveOrderRoutingConfig()
    order.routingStage = 'preferred'
    order.routingExpiresAt = DateTime.now().plus({ hours: config.preferredWindowHours })
  } else {
    order.routingStage = 'open'
    order.routingExpiresAt = null
  }

  await order.save()
}

/**
 * Whether the given vendor may accept the given order right now - eligibility
 * differs by stage: 'preferred' requires the vendor to be preferred across
 * every required technology; 'open' only requires capability (preferred or
 * not). Either way the vendor must be active and the capabilities approved
 * (liveCapabilities).
 *
 * Never an order the vendor's own user placed (identity_service.ts
 * #isSameParty) - a user who is both customer and vendor must not fulfil and
 * be paid for their own order. acceptOrder checks this again on its own.
 */
export async function vendorCanAcceptOrder(vendor: Vendor, order: Order): Promise<boolean> {
  if (await isSameParty({ customerId: order.customerId, vendor })) {
    return false
  }

  const requiredTechnologies = await getRequiredTechnologies(order)
  if (requiredTechnologies.length === 0) {
    return false
  }

  const query = liveCapabilities()
    .where('vendor_technology_capabilities.vendor_id', vendor.id)
    .whereIn('vendor_technology_capabilities.technology', requiredTechnologies)

  if (order.routingStage === 'preferred') {
    query.where('vendor_technology_capabilities.is_preferred', true)
  }

  const rows = await query.select('vendor_technology_capabilities.technology')
  return rows.length === requiredTechnologies.length
}

/**
 * Moves every order past its routing_expires_at from 'preferred' to 'open' -
 * meant to run on a schedule (see app/jobs), same pattern as
 * expire_abandoned_projects.ts.
 */
export async function escalateExpiredPreferredOrders(): Promise<number> {
  const result = await Order.query()
    .where('routingStage', 'preferred')
    .whereNotNull('routingExpiresAt')
    .where('routingExpiresAt', '<=', DateTime.now().toSQL())
    .update({ routing_stage: 'open', routing_expires_at: null })

  // Lucid's bulk update returns an array of affected row counts per dialect,
  // not a stable single number - callers only need "did anything change".
  return Array.isArray(result) ? Number(result[0] ?? 0) : Number(result)
}

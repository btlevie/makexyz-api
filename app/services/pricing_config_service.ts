/**
 * Loads versioned pricing configuration out of the database.
 *
 * A calculation must never mix constants from two configuration versions, so
 * callers load ONE resolved snapshot here and pass it through the whole
 * calculation rather than reaching back to the database per constant.
 *
 * There is deliberately no in-code fallback configuration: if the active row is
 * ambiguous or malformed this throws (and getActiveFdmConfig throws when it's
 * missing, too). Quoting $0 because a constant
 * silently defaulted is far worse than refusing to quote.
 */
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import PricingConfig from '#models/pricing_config'
import {
  validateFdmPricingConfig,
  type ResolvedFdmPricingConfig,
} from '#services/fdm_pricing_calculator'

export class PricingConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PricingConfigurationError'
  }
}

/**
 * Stored decimals arrive as strings from Postgres and numbers from SQLite.
 * Normalize once, here, so the calculator only ever sees numbers.
 */
function toNumber(value: unknown, field: string, problems: string[]): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) {
    problems.push(`${field} is not a finite number (got ${String(value)})`)
    return Number.NaN
  }
  return parsed
}

/**
 * Technologies with an active pricing configuration - what GET /materials
 * reports as `instantPricing`. Having one doesn't guarantee a part prices
 * (there may be no calculator for it yet); a part that can't be priced falls
 * through to review (see auto_quote_service.ts).
 */
export async function activePricingTechnologies(): Promise<Set<string>> {
  const rows = await PricingConfig.query().where('isActive', true).distinct('technology')
  return new Set(rows.map((row) => row.technology))
}

/** Like findActiveFdmConfig, but a missing configuration is an error too. */
export async function getActiveFdmConfig(): Promise<ResolvedFdmPricingConfig> {
  const config = await findActiveFdmConfig()
  if (!config) {
    throw new PricingConfigurationError(
      'No active FDM pricing configuration found. Seed or activate one before quoting.'
    )
  }
  return config
}

/**
 * The active FDM configuration, or null when none is active (FDM isn't
 * instantly priced then - its parts go to review). Ambiguous or malformed
 * configurations still throw: those are operator mistakes, not a choice.
 */
export async function findActiveFdmConfig(): Promise<ResolvedFdmPricingConfig | null> {
  const active = await PricingConfig.query()
    .where('technology', 'fdm')
    .where('isActive', true)
    .preload('fdmValues')

  if (active.length === 0) {
    return null
  }
  if (active.length > 1) {
    const ids = active.map((config) => config.id).join(', ')
    throw new PricingConfigurationError(
      `Expected exactly one active FDM pricing configuration, found ${active.length} (ids: ${ids}).`
    )
  }

  return resolveFdmConfig(active[0])
}

/**
 * One configuration's values as numbers, checked by the calculator's own
 * rules - the active one (findActiveFdmConfig) or a draft an admin is
 * editing or previewing. Expects `fdmValues` preloaded. Throws
 * PricingConfigurationError for a missing values row, a non-number or a
 * value the calculator would refuse.
 */
export function resolveFdmConfig(config: PricingConfig): ResolvedFdmPricingConfig {
  const label = config.isActive ? 'Active FDM pricing configuration' : 'FDM pricing configuration'
  const values = config.fdmValues
  if (!values) {
    throw new PricingConfigurationError(
      `${label} ${config.id} (version ${config.version}) has no values row.`
    )
  }

  const problems: string[] = []
  const resolved: ResolvedFdmPricingConfig = {
    id: config.id,
    version: config.version,
    modelMaterialRatePerGram: toNumber(
      values.modelMaterialRatePerGram,
      'modelMaterialRatePerGram',
      problems
    ),
    supportMaterialRatePerGram: toNumber(
      values.supportMaterialRatePerGram,
      'supportMaterialRatePerGram',
      problems
    ),
    machineRatePerHour: toNumber(values.machineRatePerHour, 'machineRatePerHour', problems),
    failureBufferMultiplier: toNumber(
      values.failureBufferMultiplier,
      'failureBufferMultiplier',
      problems
    ),
    fixedLineItemCharge: toNumber(values.fixedLineItemCharge, 'fixedLineItemCharge', problems),
    bulkFloorSmallMultiplier: toNumber(
      values.bulkFloorSmallMultiplier,
      'bulkFloorSmallMultiplier',
      problems
    ),
    bulkFloorLargeMultiplier: toNumber(
      values.bulkFloorLargeMultiplier,
      'bulkFloorLargeMultiplier',
      problems
    ),
    bulkFloorBreakGrams: toNumber(values.bulkFloorBreakGrams, 'bulkFloorBreakGrams', problems),
    bulkFloorSigmoidWidthGrams: toNumber(
      values.bulkFloorSigmoidWidthGrams,
      'bulkFloorSigmoidWidthGrams',
      problems
    ),
    quantityDecayConstant: toNumber(
      values.quantityDecayConstant,
      'quantityDecayConstant',
      problems
    ),
    oversizeThresholdMm: toNumber(values.oversizeThresholdMm, 'oversizeThresholdMm', problems),
    oversizeMultiplier: toNumber(values.oversizeMultiplier, 'oversizeMultiplier', problems),
  }

  if (problems.length > 0) {
    throw new PricingConfigurationError(
      `${label} ${config.id} (version ${config.version}) is malformed: ${problems.join('; ')}`
    )
  }

  // Same rules the calculator enforces, applied at load time so a bad
  // configuration is caught before any quote work starts. Rewrapped so that every
  // way a configuration can be unusable - absent, ambiguous, incomplete or
  // invalid - reaches callers as one error type.
  try {
    validateFdmPricingConfig(resolved)
  } catch (error) {
    throw new PricingConfigurationError(
      `${label} ${config.id} (version ${config.version}) is invalid: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }

  return resolved
}

/**
 * Makes one configuration the active one for its technology, deactivating any
 * other. Wrapped in a transaction so there is never a moment with two active
 * rows (or none) for a technology.
 */
export async function activateConfig(pricingConfigId: number): Promise<PricingConfig> {
  return db.transaction(async (trx) => {
    const config = await PricingConfig.findOrFail(pricingConfigId, { client: trx })

    await PricingConfig.query({ client: trx })
      .where('technology', config.technology)
      .whereNot('id', config.id)
      .update({ is_active: false })

    config.isActive = true
    config.activatedAt = DateTime.now()
    await config.useTransaction(trx).save()

    return config
  })
}

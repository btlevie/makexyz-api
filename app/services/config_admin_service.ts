/**
 * Admin editing of runtime configuration.
 *
 * Versioned configs (pricing, production time, order routing) are never
 * edited once they have been live: a change is a new draft version, edited
 * freely until it's activated, then frozen. Rolling back means activating an
 * older version again. Every draft is checked with the same resolve* function
 * that loads the live configuration, so a version that would break quoting or
 * routing can't be saved or activated.
 *
 * Materials, colors and shipping countries are edited in place; each change
 * is recorded in audit_events.
 */
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import string from '@adonisjs/core/helpers/string'
import { DateTime } from 'luxon'
import AuditEvent from '#models/audit_event'
import Material from '#models/material'
import MaterialColor from '#models/material_color'
import OrderRoutingConfig from '#models/order_routing_config'
import PricingConfig from '#models/pricing_config'
import ProductionTimeConfig from '#models/production_time_config'
import ProductionTimeTier from '#models/production_time_tier'
import Quote from '#models/quote'
import ServiceableCountry from '#models/serviceable_country'
import {
  calculateFdmPrice,
  InvalidPricingInputError,
  type FdmPricingInputs,
  type ResolvedFdmPricingConfig,
} from '#services/fdm_pricing_calculator'
import {
  activateConfig,
  findActiveFdmConfig,
  PricingConfigurationError,
  resolveFdmConfig,
} from '#services/pricing_config_service'
import {
  computeProductionTimeFee,
  ProductionTimeConfigurationError,
  resolveProductionTimeConfig,
} from '#services/production_time_service'
import {
  OrderRoutingConfigurationError,
  resolveOrderRoutingConfig,
} from '#services/order_routing_service'
import { buildFdmPricingInputs } from '#services/project_file_pricing_inputs'

/** A request the config can't take: 409 for state (already live), 422 for values. */
export class ConfigAdminError extends Error {
  constructor(
    message: string,
    public status: 404 | 409 | 422
  ) {
    super(message)
    this.name = 'ConfigAdminError'
  }
}

/** Controller helper: a ConfigAdminError as its status and message; anything else rethrows (500). */
export function configErrorResponse(error: unknown, response: HttpContext['response']) {
  if (error instanceof ConfigAdminError) {
    return response.status(error.status).send({ error: error.message })
  }
  throw error
}

/** A positive integer route param, or null. */
export function versionParam(value: unknown): number | null {
  const version = Number(value)
  return Number.isInteger(version) && version > 0 ? version : null
}

async function audit(
  entityType: string,
  entityId: number,
  eventType: 'created' | 'updated',
  userId: number,
  payload: Record<string, unknown>
) {
  await AuditEvent.create({ entityType, entityId, eventType, userId, payload })
}

function frozen(kind: string, version: number) {
  return new ConfigAdminError(
    `${kind} version ${version} has been live, so it can't be changed. Create a new version instead.`,
    409
  )
}

/* ------------------------------------------------------------------ */
/* Pricing                                                             */
/* ------------------------------------------------------------------ */

export const FDM_VALUE_FIELDS = [
  'modelMaterialRatePerGram',
  'supportMaterialRatePerGram',
  'machineRatePerHour',
  'failureBufferMultiplier',
  'fixedLineItemCharge',
  'bulkFloorSmallMultiplier',
  'bulkFloorLargeMultiplier',
  'bulkFloorBreakGrams',
  'bulkFloorSigmoidWidthGrams',
  'quantityDecayConstant',
  'oversizeThresholdMm',
  'oversizeMultiplier',
] as const
export type FdmValues = Record<(typeof FDM_VALUE_FIELDS)[number], number>

function toColumns(values: FdmValues) {
  return Object.fromEntries(FDM_VALUE_FIELDS.map((f) => [f, values[f].toFixed(6)])) as Record<
    (typeof FDM_VALUE_FIELDS)[number],
    string
  >
}

/** Loads a version and checks it with the live loader's rules, as a 422 when it fails. */
function checkFdm(config: PricingConfig): ResolvedFdmPricingConfig {
  try {
    return resolveFdmConfig(config)
  } catch (error) {
    if (error instanceof PricingConfigurationError) {
      throw new ConfigAdminError(error.message, 422)
    }
    throw error
  }
}

export async function findPricingConfig(technology: string, version: number) {
  const config = await PricingConfig.query()
    .where('technology', technology)
    .where('version', version)
    .preload('fdmValues')
    .preload('createdBy')
    .first()
  if (!config) throw new ConfigAdminError('Pricing version not found', 404)
  return config
}

export async function createPricingDraft(
  technology: PricingConfig['technology'],
  input: { name: string; notes?: string | null; values: FdmValues },
  userId: number
): Promise<PricingConfig> {
  if (technology !== 'fdm') {
    throw new ConfigAdminError(
      `There's no instant-pricing calculator for ${technology.toUpperCase()} yet; staff price those parts by hand.`,
      422
    )
  }

  const config = await db.transaction(async (trx) => {
    const latest = await PricingConfig.query({ client: trx })
      .where('technology', technology)
      .max('version as max')
      .first()
    const created = await PricingConfig.create(
      {
        technology,
        name: input.name,
        notes: input.notes ?? null,
        version: Number(latest?.$extras.max ?? 0) + 1,
        isActive: false,
        createdById: userId,
      },
      { client: trx }
    )
    await created.related('fdmValues').create(toColumns(input.values), { client: trx })
    await created.load('fdmValues')
    checkFdm(created) // throws -> the transaction rolls back
    return created
  })

  await audit('pricing_config', config.id, 'created', userId, {
    technology,
    version: config.version,
    values: input.values,
  })
  await config.load('createdBy')
  return config
}

export async function updatePricingDraft(
  config: PricingConfig,
  input: { name?: string; notes?: string | null; values?: FdmValues },
  userId: number
): Promise<PricingConfig> {
  if (config.activatedAt) throw frozen('Pricing', config.version)

  await db.transaction(async (trx) => {
    config.useTransaction(trx)
    if (input.name !== undefined) config.name = input.name
    if (input.notes !== undefined) config.notes = input.notes
    await config.save()
    if (input.values) {
      await config.load('fdmValues')
      config.fdmValues.useTransaction(trx)
      config.fdmValues.merge(toColumns(input.values))
      await config.fdmValues.save()
    }
    checkFdm(config)
  })

  await audit('pricing_config', config.id, 'updated', userId, {
    version: config.version,
    ...(input.values ? { values: input.values } : {}),
  })
  return config
}

export async function activatePricingVersion(config: PricingConfig, userId: number) {
  if (config.isActive) {
    throw new ConfigAdminError(`Version ${config.version} is already the active one.`, 409)
  }
  checkFdm(config)
  const previous = await PricingConfig.query()
    .where('technology', config.technology)
    .where('isActive', true)
    .first()
  await activateConfig(config.id)
  await config.refresh()
  await audit('pricing_config', config.id, 'updated', userId, {
    action: 'activated',
    technology: config.technology,
    version: config.version,
    previousVersion: previous?.version ?? null,
  })
  return config
}

export type PreviewLine = {
  label: string
  quantity: number
  /** Line price under the active version; null when there is none or it can't price the line. */
  current: number | null
  draft: number | null
  error: string | null
}

function priceOrError(inputs: FdmPricingInputs, config: ResolvedFdmPricingConfig | null) {
  if (!config) return { price: null, error: null }
  try {
    return { price: calculateFdmPrice(inputs, config).calculation.finalPriceRounded, error: null }
  } catch (error) {
    if (error instanceof InvalidPricingInputError) return { price: null, error: error.message }
    throw error
  }
}

/**
 * What a quote (or one described part) would cost under `draft` and under
 * the active version. Changes nothing.
 */
export async function previewPricing(
  draft: PricingConfig,
  request: {
    quoteUuid?: string
    part?: {
      quantity: number
      modelGrams: number
      supportGrams: number
      printHours: number
      xMm: number
      yMm: number
      zMm: number
      materialUuid: string
    }
  }
) {
  const draftConfig = checkFdm(draft)
  const activeConfig = await findActiveFdmConfig()
  const lines: PreviewLine[] = []

  if (request.quoteUuid) {
    const quote = await Quote.query()
      .where('uuid', request.quoteUuid)
      .preload('items', (items) =>
        items.preload('projectFile', (file) => file.preload('material').preload('sliceVariants'))
      )
      .first()
    if (!quote) throw new ConfigAdminError('Quote not found', 404)

    for (const item of quote.items) {
      const file = item.projectFile
      if (!file || file.technology !== draft.technology) continue
      const label = file.originalName ?? item.description
      if (!file.material) {
        lines.push({
          label,
          quantity: item.quantity,
          current: null,
          draft: null,
          error: 'No material chosen',
        })
        continue
      }
      let inputs: FdmPricingInputs
      try {
        inputs = buildFdmPricingInputs(file, file.material, item.quantity)
      } catch (error) {
        if (!(error instanceof InvalidPricingInputError)) throw error
        lines.push({
          label,
          quantity: item.quantity,
          current: null,
          draft: null,
          error: error.message,
        })
        continue
      }
      const current = priceOrError(inputs, activeConfig)
      const next = priceOrError(inputs, draftConfig)
      lines.push({
        label,
        quantity: item.quantity,
        current: current.price,
        draft: next.price,
        error: next.error ?? current.error,
      })
    }
    if (lines.length === 0) {
      throw new ConfigAdminError(
        `That quote has no ${draft.technology.toUpperCase()} parts to price.`,
        422
      )
    }
  } else if (request.part) {
    const part = request.part
    const material = await Material.findBy('uuid', part.materialUuid)
    if (!material || material.technology !== draft.technology) {
      throw new ConfigAdminError(`Choose a ${draft.technology.toUpperCase()} material.`, 422)
    }
    if (material.trueCostPerGram === null) {
      throw new ConfigAdminError(
        `${material.name} has no true cost per gram, which the bulk floor needs. Set it under Materials.`,
        422
      )
    }
    const inputs: FdmPricingInputs = {
      quantity: part.quantity,
      modelGrams: part.modelGrams,
      supportGrams: part.supportGrams,
      printHours: part.printHours,
      trueFilamentCostPerGram: Number(material.trueCostPerGram),
      xMm: part.xMm,
      yMm: part.yMm,
      zMm: part.zMm,
    }
    const current = priceOrError(inputs, activeConfig)
    const next = priceOrError(inputs, draftConfig)
    if (next.error) throw new ConfigAdminError(next.error, 422)
    lines.push({
      label: `${material.name} part`,
      quantity: part.quantity,
      current: current.price,
      draft: next.price,
      error: null,
    })
  }

  const sum = (key: 'current' | 'draft') =>
    lines.some((line) => line[key] === null)
      ? null
      : Math.round(lines.reduce((total, line) => total + (line[key] ?? 0), 0) * 100) / 100

  return {
    draftVersion: draft.version,
    activeVersion: activeConfig?.version ?? null,
    lines,
    totals: { current: sum('current'), draft: sum('draft') },
  }
}

/* ------------------------------------------------------------------ */
/* Production time (rush)                                              */
/* ------------------------------------------------------------------ */

type ProductionTimeInput = {
  name?: string
  notes?: string | null
  standardBusinessDays?: number
  baseFee?: number
  growthRate?: number
  tierBusinessDays?: number[]
}

function checkProductionTime(config: ProductionTimeConfig) {
  try {
    return resolveProductionTimeConfig(config)
  } catch (error) {
    if (error instanceof ProductionTimeConfigurationError) {
      throw new ConfigAdminError(error.message, 422)
    }
    throw error
  }
}

/** The fee for each tier under a version, for showing next to it. */
export function productionTimeTierFees(config: ProductionTimeConfig) {
  try {
    const resolved = resolveProductionTimeConfig(config)
    return resolved.tierBusinessDays.map((days) => ({
      businessDays: days,
      fee: computeProductionTimeFee(days, resolved),
    }))
  } catch (error) {
    if (error instanceof ProductionTimeConfigurationError) return null
    throw error
  }
}

export async function findProductionTimeConfig(version: number) {
  const config = await ProductionTimeConfig.query()
    .where('version', version)
    .preload('tiers', (q) => q.orderBy('businessDays', 'desc'))
    .preload('createdBy')
    .first()
  if (!config) throw new ConfigAdminError('Production-time version not found', 404)
  return config
}

async function replaceTiers(config: ProductionTimeConfig, days: number[], trx: any) {
  await ProductionTimeTier.query({ client: trx })
    .where('productionTimeConfigId', config.id)
    .delete()
  for (const businessDays of days) {
    await ProductionTimeTier.create(
      { productionTimeConfigId: config.id, businessDays },
      { client: trx }
    )
  }
}

export async function createProductionTimeDraft(
  input: Required<Omit<ProductionTimeInput, 'notes'>> & { notes?: string | null },
  userId: number
) {
  const config = await db.transaction(async (trx) => {
    const latest = await ProductionTimeConfig.query({ client: trx }).max('version as max').first()
    const created = await ProductionTimeConfig.create(
      {
        name: input.name,
        notes: input.notes ?? null,
        version: Number(latest?.$extras.max ?? 0) + 1,
        isActive: false,
        standardBusinessDays: input.standardBusinessDays,
        baseFee: input.baseFee.toFixed(6),
        growthRate: input.growthRate.toFixed(6),
        createdById: userId,
      },
      { client: trx }
    )
    await replaceTiers(created, input.tierBusinessDays, trx)
    await created.load('tiers', (q) => q.orderBy('businessDays', 'desc'))
    checkProductionTime(created)
    return created
  })
  await audit('production_time_config', config.id, 'created', userId, {
    version: config.version,
    ...input,
  })
  await config.load('createdBy')
  return config
}

export async function updateProductionTimeDraft(
  config: ProductionTimeConfig,
  input: ProductionTimeInput,
  userId: number
) {
  if (config.activatedAt) throw frozen('Production-time', config.version)
  await db.transaction(async (trx) => {
    config.useTransaction(trx)
    if (input.name !== undefined) config.name = input.name
    if (input.notes !== undefined) config.notes = input.notes
    if (input.standardBusinessDays !== undefined)
      config.standardBusinessDays = input.standardBusinessDays
    if (input.baseFee !== undefined) config.baseFee = input.baseFee.toFixed(6)
    if (input.growthRate !== undefined) config.growthRate = input.growthRate.toFixed(6)
    await config.save()
    if (input.tierBusinessDays) await replaceTiers(config, input.tierBusinessDays, trx)
    await config.load('tiers', (q) => q.orderBy('businessDays', 'desc'))
    checkProductionTime(config)
  })
  await audit('production_time_config', config.id, 'updated', userId, {
    version: config.version,
    ...input,
  })
  return config
}

export async function activateProductionTimeVersion(config: ProductionTimeConfig, userId: number) {
  if (config.isActive) {
    throw new ConfigAdminError(`Version ${config.version} is already the active one.`, 409)
  }
  checkProductionTime(config)
  const previous = await db.transaction(async (trx) => {
    const was = await ProductionTimeConfig.query({ client: trx }).where('isActive', true).first()
    await ProductionTimeConfig.query({ client: trx })
      .whereNot('id', config.id)
      .update({ is_active: false })
    config.useTransaction(trx)
    config.isActive = true
    config.activatedAt = DateTime.now()
    await config.save()
    return was
  })
  await audit('production_time_config', config.id, 'updated', userId, {
    action: 'activated',
    version: config.version,
    previousVersion: previous?.version ?? null,
  })
  return config
}

/* ------------------------------------------------------------------ */
/* Order routing                                                       */
/* ------------------------------------------------------------------ */

function checkRouting(config: OrderRoutingConfig) {
  try {
    return resolveOrderRoutingConfig(config)
  } catch (error) {
    if (error instanceof OrderRoutingConfigurationError) {
      throw new ConfigAdminError(error.message, 422)
    }
    throw error
  }
}

export async function findRoutingConfig(version: number) {
  const config = await OrderRoutingConfig.query()
    .where('version', version)
    .preload('createdBy')
    .first()
  if (!config) throw new ConfigAdminError('Routing version not found', 404)
  return config
}

export async function createRoutingDraft(
  input: { name: string; notes?: string | null; preferredWindowHours: number },
  userId: number
) {
  const config = await db.transaction(async (trx) => {
    const latest = await OrderRoutingConfig.query({ client: trx }).max('version as max').first()
    const created = await OrderRoutingConfig.create(
      {
        name: input.name,
        notes: input.notes ?? null,
        version: Number(latest?.$extras.max ?? 0) + 1,
        isActive: false,
        preferredWindowHours: input.preferredWindowHours,
        createdById: userId,
      },
      { client: trx }
    )
    checkRouting(created)
    return created
  })
  await audit('order_routing_config', config.id, 'created', userId, {
    version: config.version,
    ...input,
  })
  await config.load('createdBy')
  return config
}

export async function updateRoutingDraft(
  config: OrderRoutingConfig,
  input: { name?: string; notes?: string | null; preferredWindowHours?: number },
  userId: number
) {
  if (config.activatedAt) throw frozen('Routing', config.version)
  if (input.name !== undefined) config.name = input.name
  if (input.notes !== undefined) config.notes = input.notes
  if (input.preferredWindowHours !== undefined)
    config.preferredWindowHours = input.preferredWindowHours
  checkRouting(config)
  await config.save()
  await audit('order_routing_config', config.id, 'updated', userId, {
    version: config.version,
    ...input,
  })
  return config
}

export async function activateRoutingVersion(config: OrderRoutingConfig, userId: number) {
  if (config.isActive) {
    throw new ConfigAdminError(`Version ${config.version} is already the active one.`, 409)
  }
  checkRouting(config)
  const previous = await db.transaction(async (trx) => {
    const was = await OrderRoutingConfig.query({ client: trx }).where('isActive', true).first()
    await OrderRoutingConfig.query({ client: trx })
      .whereNot('id', config.id)
      .update({ is_active: false })
    config.useTransaction(trx)
    config.isActive = true
    config.activatedAt = DateTime.now()
    await config.save()
    return was
  })
  await audit('order_routing_config', config.id, 'updated', userId, {
    action: 'activated',
    version: config.version,
    previousVersion: previous?.version ?? null,
  })
  return config
}

/* ------------------------------------------------------------------ */
/* Materials and colors                                                */
/* ------------------------------------------------------------------ */

export async function listMaterials() {
  return Material.query()
    .preload('colors', (q) => q.orderBy('isDefault', 'desc').orderBy('name', 'asc'))
    .orderBy('technology', 'asc')
    .orderBy('isDefault', 'desc')
    .orderBy('name', 'asc')
}

export async function createMaterial(
  input: {
    name: string
    description?: string | null
    technology: Material['technology']
    trueCostPerGram?: number | null
    densityGPerCm3?: number | null
    color: { name: string; hex?: string | null }
  },
  userId: number
) {
  const material = await db.transaction(async (trx) => {
    const created = await Material.create(
      {
        uuid: string.uuid(),
        name: input.name,
        description: input.description ?? null,
        technology: input.technology,
        // A technology's first material becomes its default, so it's never without one.
        isDefault: !(await Material.query({ client: trx })
          .where('technology', input.technology)
          .first()),
        trueCostPerGram: input.trueCostPerGram?.toFixed(6) ?? null,
        densityGPerCm3: input.densityGPerCm3?.toFixed(4) ?? null,
      },
      { client: trx }
    )
    await MaterialColor.create(
      {
        uuid: string.uuid(),
        materialId: created.id,
        name: input.color.name,
        hex: input.color.hex ?? null,
        isDefault: true,
      },
      { client: trx }
    )
    return created
  })
  await audit('material', material.id, 'created', userId, { uuid: material.uuid, ...input })
  await material.load('colors')
  return material
}

export async function updateMaterial(
  material: Material,
  input: {
    name?: string
    description?: string | null
    trueCostPerGram?: number | null
    densityGPerCm3?: number | null
    isDefault?: true
  },
  userId: number
) {
  await db.transaction(async (trx) => {
    if (input.isDefault) {
      // Always clear the others, so this also repairs a technology with several defaults.
      await Material.query({ client: trx })
        .where('technology', material.technology)
        .whereNot('id', material.id)
        .update({ is_default: false })
      material.isDefault = true
    }
    material.useTransaction(trx)
    if (input.name !== undefined) material.name = input.name
    if (input.description !== undefined) material.description = input.description
    if (input.trueCostPerGram !== undefined) {
      material.trueCostPerGram =
        input.trueCostPerGram === null ? null : input.trueCostPerGram.toFixed(6)
    }
    if (input.densityGPerCm3 !== undefined) {
      material.densityGPerCm3 =
        input.densityGPerCm3 === null ? null : input.densityGPerCm3.toFixed(4)
    }
    await material.save()
  })
  await audit('material', material.id, 'updated', userId, { uuid: material.uuid, ...input })
  await material.load('colors', (q) => q.orderBy('isDefault', 'desc').orderBy('name', 'asc'))
  return material
}

export async function createColor(
  material: Material,
  input: { name: string; hex?: string | null },
  userId: number
) {
  const exists = await MaterialColor.query()
    .where('materialId', material.id)
    .where('name', input.name)
    .first()
  if (exists)
    throw new ConfigAdminError(`${material.name} already has a color named ${input.name}.`, 422)
  const color = await MaterialColor.create({
    uuid: string.uuid(),
    materialId: material.id,
    name: input.name,
    hex: input.hex ?? null,
    isDefault: false,
  })
  await audit('material_color', color.id, 'created', userId, {
    uuid: color.uuid,
    materialUuid: material.uuid,
    ...input,
  })
  return color
}

export async function updateColor(
  color: MaterialColor,
  input: { name?: string; hex?: string | null; isDefault?: true },
  userId: number
) {
  if (input.name !== undefined && input.name !== color.name) {
    const clash = await MaterialColor.query()
      .where('materialId', color.materialId)
      .where('name', input.name)
      .whereNot('id', color.id)
      .first()
    if (clash) throw new ConfigAdminError(`There's already a color named ${input.name}.`, 422)
  }
  await db.transaction(async (trx) => {
    if (input.isDefault) {
      await MaterialColor.query({ client: trx })
        .where('materialId', color.materialId)
        .whereNot('id', color.id)
        .update({ is_default: false })
      color.isDefault = true
    }
    color.useTransaction(trx)
    if (input.name !== undefined) color.name = input.name
    if (input.hex !== undefined) color.hex = input.hex
    await color.save()
  })
  await audit('material_color', color.id, 'updated', userId, { uuid: color.uuid, ...input })
  return color
}

/* ------------------------------------------------------------------ */
/* Shipping countries                                                  */
/* ------------------------------------------------------------------ */

// serviceable_countries is keyed by country code, not a numeric id, so its
// audit rows use entity_id 0 and carry the code in the payload.
const COUNTRY_ENTITY_ID = 0

export async function createServiceableCountry(
  input: { countryCode: string; countryName: string; isActive: boolean },
  userId: number
) {
  if (await ServiceableCountry.findBy('countryCode', input.countryCode)) {
    throw new ConfigAdminError(`${input.countryCode} is already on the list.`, 422)
  }
  const country = await ServiceableCountry.create(input)
  await audit('serviceable_country', COUNTRY_ENTITY_ID, 'created', userId, input)
  return country
}

export async function setServiceableCountry(
  country: ServiceableCountry,
  isActive: boolean,
  userId: number
) {
  country.isActive = isActive
  await country.save()
  await audit('serviceable_country', COUNTRY_ENTITY_ID, 'updated', userId, {
    countryCode: country.countryCode,
    isActive,
  })
  return country
}

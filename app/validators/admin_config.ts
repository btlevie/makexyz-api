import vine from '@vinejs/vine'

/**
 * Admin editing of runtime configuration (config_admin_service.ts): versioned
 * pricing, production-time and routing drafts, materials, colors and
 * shipping countries. Ranges here are sanity bounds; the services re-check
 * every draft with the same rules the live configuration is loaded with.
 */

const name = () => vine.string().trim().minLength(1).maxLength(255)
const notes = () => vine.string().trim().maxLength(2000).nullable().optional()
/** Six decimals, matching the decimal(12, 6) config columns. */
const constant = () => vine.number().min(0).max(1_000_000).decimal([0, 6])

/** The FDM calculator's twelve constants (fdm_pricing_config_values). */
const fdmValues = () =>
  vine.object({
    modelMaterialRatePerGram: constant(),
    supportMaterialRatePerGram: constant(),
    machineRatePerHour: constant(),
    failureBufferMultiplier: constant(),
    fixedLineItemCharge: constant(),
    bulkFloorSmallMultiplier: constant(),
    bulkFloorLargeMultiplier: constant(),
    bulkFloorBreakGrams: constant(),
    bulkFloorSigmoidWidthGrams: constant(),
    quantityDecayConstant: constant(),
    oversizeThresholdMm: constant(),
    oversizeMultiplier: constant(),
  })

export const createPricingDraftValidator = vine.create({
  name: name(),
  notes: notes(),
  values: fdmValues(),
})

export const updatePricingDraftValidator = vine.create({
  name: name().optional(),
  notes: notes(),
  values: fdmValues().optional(),
})

/** A part to price under the draft and the active configuration - one of quoteUuid or part. */
export const previewPricingValidator = vine.create({
  quoteUuid: vine.string().trim().uuid().optional().requiredIfMissing('part'),
  part: vine
    .object({
      quantity: vine.number().withoutDecimals().min(1).max(100_000),
      modelGrams: vine.number().min(0).max(1_000_000),
      supportGrams: vine.number().min(0).max(1_000_000),
      printHours: vine.number().min(0).max(10_000),
      xMm: vine.number().min(0).max(10_000),
      yMm: vine.number().min(0).max(10_000),
      zMm: vine.number().min(0).max(10_000),
      materialUuid: vine.string().trim().uuid(),
    })
    .optional(),
})

const productionTimeFields = {
  standardBusinessDays: vine.number().withoutDecimals().min(1).max(60),
  baseFee: constant(),
  growthRate: vine.number().min(0).max(100).decimal([0, 6]),
  tierBusinessDays: vine
    .array(vine.number().withoutDecimals().min(1).max(60))
    .minLength(1)
    .maxLength(20)
    .distinct(),
}

export const createProductionTimeDraftValidator = vine.create({
  name: name(),
  notes: notes(),
  ...productionTimeFields,
})

export const updateProductionTimeDraftValidator = vine.create({
  name: name().optional(),
  notes: notes(),
  standardBusinessDays: productionTimeFields.standardBusinessDays.clone().optional(),
  baseFee: constant().optional(),
  growthRate: productionTimeFields.growthRate.clone().optional(),
  tierBusinessDays: productionTimeFields.tierBusinessDays.clone().optional(),
})

export const createRoutingDraftValidator = vine.create({
  name: name(),
  notes: notes(),
  preferredWindowHours: vine
    .number()
    .withoutDecimals()
    .min(1)
    .max(24 * 30),
})

export const updateRoutingDraftValidator = vine.create({
  name: name().optional(),
  notes: notes(),
  preferredWindowHours: vine
    .number()
    .withoutDecimals()
    .min(1)
    .max(24 * 30)
    .optional(),
})

const hex = () =>
  vine
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .optional()

export const createMaterialValidator = vine.create({
  name: name(),
  description: vine.string().trim().maxLength(2000).nullable().optional(),
  technology: vine.enum(['fdm', 'sla', 'sls'] as const),
  trueCostPerGram: vine.number().min(0).max(1000).decimal([0, 6]).nullable().optional(),
  densityGPerCm3: vine.number().min(0.01).max(100).decimal([0, 4]).nullable().optional(),
  /** The first color; every material needs a default color. */
  color: vine.object({ name: name(), hex: hex() }),
})

/** Technology isn't editable: quotes and vendor rates are tied to it. */
export const updateMaterialValidator = vine.create({
  name: name().optional(),
  description: vine.string().trim().maxLength(2000).nullable().optional(),
  trueCostPerGram: vine.number().min(0).max(1000).decimal([0, 6]).nullable().optional(),
  densityGPerCm3: vine.number().min(0.01).max(100).decimal([0, 4]).nullable().optional(),
  /** Only `true`: a default moves by making another material the default. */
  isDefault: vine.literal(true).optional(),
})

export const createColorValidator = vine.create({
  name: name(),
  hex: hex(),
})

export const updateColorValidator = vine.create({
  name: name().optional(),
  hex: hex(),
  isDefault: vine.literal(true).optional(),
})

export const createServiceableCountryValidator = vine.create({
  countryCode: vine
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  countryName: name(),
  isActive: vine.boolean(),
})

export const updateServiceableCountryValidator = vine.create({
  isActive: vine.boolean(),
})

import vine from '@vinejs/vine'
import manualQuotesConfig from '#config/manual_quotes'

/** A freeform quote line. The unit price is a decimal string (money is never a float). */
const line = () =>
  vine.object({
    lineKind: vine.enum(['part', 'service', 'shipping'] as const),
    description: vine.string().trim().minLength(1).maxLength(500),
    quantity: vine.number().withoutDecimals().min(1).max(100_000),
    unitPrice: vine
      .string()
      .trim()
      .regex(/^\d{1,8}(\.\d{1,2})?$/),
    projectFileUuid: vine.string().trim().uuid().nullable().optional(),
    materialUuid: vine.string().trim().uuid().nullable().optional(),
  })

const lines = () => vine.array(line()).maxLength(manualQuotesConfig.maxLines)

/** POST /v1/vendor/projects/:projectUuid/quotes - a new draft (or the next revision). */
export const createManualQuoteValidator = vine.create({
  lines: lines().optional(),
  notes: vine.string().trim().maxLength(5000).nullable().optional(),
  quotedDestinationCountry: vine.string().trim().fixedLength(2),
  quotedDestinationPostalCode: vine.string().trim().maxLength(20).nullable().optional(),
})

/** PATCH /v1/vendor/projects/:projectUuid/quotes/:uuid - drafts only; lines replace every line. */
export const updateManualQuoteValidator = vine.create({
  lines: lines().optional(),
  notes: vine.string().trim().maxLength(5000).nullable().optional(),
  quotedDestinationCountry: vine.string().trim().fixedLength(2).optional(),
  quotedDestinationPostalCode: vine.string().trim().maxLength(20).nullable().optional(),
})

/** POST /v1/vendor/projects/:projectUuid/quotes/:uuid/send */
export const sendManualQuoteValidator = vine.create({
  expiresInDays: vine
    .number()
    .withoutDecimals()
    .min(1)
    .max(manualQuotesConfig.expiry.maxDays)
    .optional(),
})

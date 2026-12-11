import vine from '@vinejs/vine'
import { ALL_MATERIAL_TECHNOLOGIES } from '#services/material_service'

const ALLOWED_EXTENSIONS = [
  'stl',
  'obj',
  'dxf',
  'off',
  'ply',
  '3ds',
  'wrl',
  'step',
  'stp',
  'igs',
  'iges',
  'zip',
] as const

export const uploadProjectFileValidator = vine.create({
  projectUuid: vine.string().uuid().optional(),
  technology: vine.enum(ALL_MATERIAL_TECHNOLOGIES).optional(),
  files: vine.array(
    vine.file({
      size: '100mb',
      extnames: [...ALLOWED_EXTENSIONS],
    })
  ),
})

/**
 * Required, not optional - setting the technology is the entire point of the
 * endpoint that uses this.
 */
export const updateProjectFileTechnologyValidator = vine.create({
  technology: vine.enum(ALL_MATERIAL_TECHNOLOGIES),
})

/**
 * Required, not optional - same reasoning as technology above.
 */
export const updateProjectFileMaterialValidator = vine.create({
  materialUuid: vine.string().uuid(),
})

/**
 * Required, not optional - same reasoning as technology/material above.
 */
export const updateProjectFileColorValidator = vine.create({
  colorUuid: vine.string().uuid(),
})

/**
 * No `error` field - the slicer pipeline has no partial/recoverable-warning
 * state to report. Every failure is fatal and already goes through
 * sliceResultValidator's `status: 'failed'` path instead.
 */
export const slicingProgressValidator = vine.create({
  stage: vine.string(),
  percent: vine.number().min(0).max(100),
})

const SLICE_VARIANTS = ['baseline', 'infill_probe', 'layer_height_probe'] as const

/**
 * Why slicing failed, sent by the slicer with a failed result. The first four
 * are problems with the customer's file; 'internal' is ours (storage, the
 * slicer's own output, anything unexpected). The quote page shows a message
 * per code, never the raw error.
 */
export const SLICING_FAILURE_REASONS = [
  'empty_file',
  'unreadable',
  'not_watertight',
  'unsliceable',
  'internal',
] as const
export type SlicingFailureReason = (typeof SLICING_FAILURE_REASONS)[number]

export const sliceResultValidator = vine.create({
  status: vine.enum(['completed', 'failed'] as const),
  gcodeStorageKey: vine.string().optional(),
  // Sent only on the first slice of a non-STL upload (see sqs_service.ts).
  previewStorageKey: vine.string().optional(),
  volume: vine.number().optional(),
  x: vine.number().optional(),
  y: vine.number().optional(),
  z: vine.number().optional(),
  infill: vine.number().optional(),
  layerHeight: vine.number().optional(),
  supportMaterialGrams: vine.number().optional(),
  modelMaterialGrams: vine.number().optional(),
  printTimeEstimatedSeconds: vine.number().optional(),
  surfaceAreaMm2: vine.number().optional(),
  error: vine.string().optional(),
  // Optional: a slicer deployed before codes existed sends only `error`.
  reason: vine.enum(SLICING_FAILURE_REASONS).optional(),
  // The part was measured but is too big for the printer, so it wasn't sliced:
  // no G-code or variants come with it.
  exceedsBuildVolume: vine.boolean().optional(),
  variants: vine
    .array(
      vine.object({
        variant: vine.enum(SLICE_VARIANTS),
        infill: vine.number().optional(), // absent for SLA variants - no infill analog
        layerHeight: vine.number(),
        filamentUsedGrams: vine.number(),
        printTimeEstimatedSeconds: vine.number(),
        gcodeStorageKey: vine.string(),
      })
    )
    .minLength(1)
    .distinct('variant')
    .optional(),
})

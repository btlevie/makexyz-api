import vine from '@vinejs/vine'

export const LOCATION_CANDIDATE_STATUSES = ['new', 'notified', 'dismissed', 'actioned'] as const

/** POST /v1/admin/location-candidates/:uuid/action - an optional slug for the new city page. */
export const actionLocationCandidateValidator = vine.create({
  slug: vine
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,98}[a-z0-9]$/)
    .optional(),
})

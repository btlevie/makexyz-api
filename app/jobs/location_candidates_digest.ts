import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import { sendCandidatesDigest } from '#services/city_page_candidate_service'

interface LocationCandidatesDigestPayload {}

/**
 * Weekly: finds searched places with demand but no city page, and emails
 * admins the new ones (and reminders) - city_page_candidate_service.ts.
 */
export default class LocationCandidatesDigest extends Job<LocationCandidatesDigestPayload> {
  static options: JobOptions = {
    queue: 'default',
    maxRetries: 1,
  }

  async execute() {
    const listed = await sendCandidatesDigest()
    if (listed > 0) logger.info({ listed }, 'Sent the city-page candidates digest')
  }

  async failed(error: Error) {
    logger.error({ error: error.message }, 'LocationCandidatesDigest failed')
  }
}

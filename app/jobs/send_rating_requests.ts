import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import { sendRatingRequests } from '#services/vendor_rating_service'

interface SendRatingRequestsPayload {}

/**
 * Daily: asks customers to rate delivered orders - 3, 7 and 14 days after
 * delivery, until they do (vendor_rating_service.ts#sendRatingRequests).
 */
export default class SendRatingRequests extends Job<SendRatingRequestsPayload> {
  static options: JobOptions = {
    queue: 'default',
    maxRetries: 1,
  }

  async execute() {
    const sent = await sendRatingRequests()
    if (sent > 0) logger.info({ sent }, 'Sent rating requests')
  }

  async failed(error: Error) {
    logger.error({ error: error.message }, 'SendRatingRequests failed')
  }
}

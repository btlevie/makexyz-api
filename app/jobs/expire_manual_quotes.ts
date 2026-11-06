import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import { expireManualQuotes } from '#services/manual_quote_service'

interface ExpireManualQuotesPayload {}

/**
 * Hourly: sent manual quotes past their expiry are rejected as `abandoned`,
 * with a note in the thread (manual_quote_service.ts#expireManualQuotes).
 */
export default class ExpireManualQuotes extends Job<ExpireManualQuotesPayload> {
  static options: JobOptions = {
    queue: 'default',
    maxRetries: 1,
  }

  async execute() {
    const expired = await expireManualQuotes()
    if (expired > 0) logger.info({ expired }, 'Expired manual quotes')
  }

  async failed(error: Error) {
    logger.error({ error: error.message }, 'ExpireManualQuotes failed')
  }
}

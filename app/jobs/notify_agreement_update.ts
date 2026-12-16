import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import { sendAgreementNotices } from '#services/agreement_notice_service'

interface NotifyAgreementUpdatePayload {}

/**
 * Hourly: emails vendors who haven't accepted the current vendor agreement
 * version - the notice, an earlier-date notice, and the pre-deadline
 * reminder (agreement_notice_service.ts).
 */
export default class NotifyAgreementUpdate extends Job<NotifyAgreementUpdatePayload> {
  static options: JobOptions = {
    queue: 'default',
    maxRetries: 1,
  }

  async execute() {
    const counts = await sendAgreementNotices()
    if (counts.notice + counts.date_moved_earlier + counts.reminder > 0) {
      logger.info(counts, 'Sent vendor agreement emails')
    }
  }

  async failed(error: Error) {
    logger.error({ error: error.message }, 'NotifyAgreementUpdate failed')
  }
}

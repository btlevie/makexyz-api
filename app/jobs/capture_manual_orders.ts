import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import { captureManualOrders } from '#services/checkout_service'

interface CaptureManualOrdersPayload {}

/**
 * Hourly: captures manual orders whose payment is still only authorized -
 * a capture that failed at checkout (checkout_service.ts#captureManualOrders).
 */
export default class CaptureManualOrders extends Job<CaptureManualOrdersPayload> {
  static options: JobOptions = {
    queue: 'default',
    maxRetries: 1,
  }

  async execute() {
    const result = await captureManualOrders()
    if (result.captured + result.failed > 0) logger.info(result, 'Retried manual order captures')
  }

  async failed(error: Error) {
    logger.error({ error: error.message }, 'CaptureManualOrders failed')
  }
}

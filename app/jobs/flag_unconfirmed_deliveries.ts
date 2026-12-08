import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import { flagUnconfirmedDeliveries } from '#services/manual_order_service'

interface FlagUnconfirmedDeliveriesPayload {}

/**
 * Daily: manual orders shipped on vendor-entered tracking that the carrier
 * never reported delivered get an unconfirmed_delivery case
 * (manual_order_service.ts#flagUnconfirmedDeliveries).
 */
export default class FlagUnconfirmedDeliveries extends Job<FlagUnconfirmedDeliveriesPayload> {
  static options: JobOptions = {
    queue: 'default',
    maxRetries: 1,
  }

  async execute() {
    const opened = await flagUnconfirmedDeliveries()
    if (opened > 0) logger.info({ opened }, 'Flagged unconfirmed deliveries')
  }

  async failed(error: Error) {
    logger.error({ error: error.message }, 'FlagUnconfirmedDeliveries failed')
  }
}

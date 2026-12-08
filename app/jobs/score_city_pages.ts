import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import logger from '@adonisjs/core/services/logger'
import { scoreCityPages } from '#services/city_page_scoring_service'

interface ScoreCityPagesPayload {}

/**
 * Weekly: decides which city pages are indexable - supply, demand (Search
 * Console + first-party) or revenue - and their served areas
 * (city_page_scoring_service.ts).
 */
export default class ScoreCityPages extends Job<ScoreCityPagesPayload> {
  static options: JobOptions = {
    queue: 'default',
    maxRetries: 1,
  }

  async execute() {
    const { pages, ...summary } = await scoreCityPages()
    logger.info({ ...summary, pages: pages.length }, 'Scored city pages')
  }

  async failed(error: Error) {
    logger.error({ error: error.message }, 'ScoreCityPages failed')
  }
}

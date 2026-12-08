import { readFile } from 'node:fs/promises'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { scoreCityPages } from '#services/city_page_scoring_service'
import { parseSearchConsoleCsv, type PageMetricsRow } from '#services/search_console_service'

/**
 * Scores city pages now, like the weekly ScoreCityPages job. --gsc reads a
 * Search Console "Pages" export instead of the API (the manual fallback when
 * the service account isn't set up); --dry-run prints the outcome without
 * saving anything.
 *
 *   node ace seo:score-city-pages
 *   node ace seo:score-city-pages --gsc ./Pages.csv --dry-run
 */
export default class SeoScoreCityPages extends BaseCommand {
  static commandName = 'seo:score-city-pages'
  static description = 'Decide which city pages are indexable (supply, demand, revenue)'
  static options: CommandOptions = { startApp: true }

  @flags.string({ description: 'A Search Console "Pages" CSV export to use instead of the API' })
  declare gsc: string

  @flags.boolean({ description: 'Report without saving', default: false })
  declare dryRun: boolean

  async run() {
    let gscRows: PageMetricsRow[] | undefined
    if (this.gsc) {
      try {
        gscRows = parseSearchConsoleCsv(await readFile(this.gsc, 'utf8'))
      } catch (error) {
        this.logger.error(`Could not read ${this.gsc}: ${(error as Error).message}`)
        this.exitCode = 1
        return
      }
    }

    const summary = await scoreCityPages({ gscRows, dryRun: this.dryRun })
    this.logger.info(
      `${this.dryRun ? '[dry run] ' : ''}Scored ${summary.scored} city pages: ${summary.indexable} indexable (Search Console: ${summary.gsc})`
    )
    if (summary.newlyIndexable.length) {
      this.logger.info(`Newly indexable: ${summary.newlyIndexable.join(', ')}`)
    }
    if (summary.noLongerIndexable.length) {
      this.logger.info(`No longer indexable: ${summary.noLongerIndexable.join(', ')}`)
    }
  }
}

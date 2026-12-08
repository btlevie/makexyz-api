import { readFile } from 'node:fs/promises'
import { args, BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import {
  importLegacyServiceLocations,
  type LegacyLocationRow,
} from '#services/legacy_import_service'

/**
 * Imports legacy city pages (names, slugs and postal codes only) from a JSON
 * export (format in legacy_import_service.ts). ZIP-suffixed legacy slugs
 * become postal codes of their city's page. Idempotent.
 *
 *   node ace legacy:import-service-locations ./cities.json --dry-run
 */
export default class LegacyImportServiceLocations extends BaseCommand {
  static commandName = 'legacy:import-service-locations'
  static description = 'Import legacy city pages from a JSON export'
  static options: CommandOptions = { startApp: true }

  @args.string({ description: 'Path to the JSON export (an array of city pages)' })
  declare file: string

  @flags.boolean({ description: 'Report without writing', default: false })
  declare dryRun: boolean

  async run() {
    let rows: LegacyLocationRow[]
    try {
      rows = JSON.parse(await readFile(this.file, 'utf8'))
      if (!Array.isArray(rows)) throw new Error('expected a JSON array')
    } catch (error) {
      this.logger.error(`Could not read ${this.file}: ${(error as Error).message}`)
      this.exitCode = 1
      return
    }

    const summary = await importLegacyServiceLocations(rows, { dryRun: this.dryRun })
    this.logger.info(
      `${this.dryRun ? '[dry run] ' : ''}${summary.created} city pages created, ${summary.existing} already there, ${summary.postalCodesAdded} postal codes added, ${summary.invalid.length} invalid`
    )
    for (const invalid of summary.invalid.slice(0, 20)) {
      this.logger.warning(`Invalid row ${String(invalid.slug)}: ${invalid.reason}`)
    }
  }
}

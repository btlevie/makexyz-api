import { readFile } from 'node:fs/promises'
import { args, BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { importLegacyRatings, type LegacyRatingRow } from '#services/legacy_import_service'

/**
 * Imports completed, approved ratings from a legacy JSON export (format in
 * legacy_import_service.ts). Makers are matched to vendors by account email.
 * Idempotent - re-running skips what's already imported.
 *
 *   node ace legacy:import-vendor-ratings ./ratings.json --dry-run
 *   node ace legacy:import-vendor-ratings ./ratings.json
 */
export default class LegacyImportVendorRatings extends BaseCommand {
  static commandName = 'legacy:import-vendor-ratings'
  static description = 'Import legacy vendor ratings from a JSON export'
  static options: CommandOptions = { startApp: true }

  @args.string({ description: 'Path to the JSON export (an array of ratings)' })
  declare file: string

  @flags.boolean({ description: 'Report without writing', default: false })
  declare dryRun: boolean

  async run() {
    let rows: LegacyRatingRow[]
    try {
      rows = JSON.parse(await readFile(this.file, 'utf8'))
      if (!Array.isArray(rows)) throw new Error('expected a JSON array')
    } catch (error) {
      this.logger.error(`Could not read ${this.file}: ${(error as Error).message}`)
      this.exitCode = 1
      return
    }

    const summary = await importLegacyRatings(rows, { dryRun: this.dryRun })
    const prefix = this.dryRun ? '[dry run] ' : ''
    this.logger.info(
      `${prefix}${summary.imported} imported, ${summary.alreadyImported} already imported, ${summary.invalid.length} invalid; ${summary.vendorsUpdated} vendors updated; ${summary.hiddenText} with text hidden by moderation`
    )
    if (summary.unmatchedMakers.length) {
      this.logger.warning(
        `No vendor with these makers' emails (skipped): ${summary.unmatchedMakers.join(', ')}`
      )
    }
    for (const invalid of summary.invalid.slice(0, 20)) {
      this.logger.warning(`Invalid row ${String(invalid.legacyId)}: ${invalid.reason}`)
    }
  }
}

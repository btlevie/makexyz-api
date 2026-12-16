import { readFile } from 'node:fs/promises'
import { args, BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import {
  importLegacyPayoutAccounts,
  LegacyPayoutImportAlreadyRunError,
  type LegacyPayoutRow,
} from '#services/legacy_payout_account_service'

/**
 * Imports legacy vendors' payout details, keyed by email, so they're linked
 * when each vendor accepts their invitation (legacy_payout_account_service.ts).
 * Runs once: it refuses if the table already has rows. Every Stripe account is
 * confirmed with Stripe first; rows go in one transaction. Never contacts
 * vendors. The server won't start in production until this has run.
 *
 *   node ace legacy:import-payout-accounts ./payout_accounts.json
 *
 * The file is a JSON array of
 *   { "makerEmail": "...", "stripeAccountId": "acct_..." | null,
 *     "paypalEmail": "..." | null, "primaryMethod": "stripe" | "paypal" | null }
 */
export default class LegacyImportPayoutAccounts extends BaseCommand {
  static commandName = 'legacy:import-payout-accounts'
  static description = 'Import legacy vendor payout accounts from a JSON export (runs once)'
  static options: CommandOptions = { startApp: true }

  @args.string({ description: 'Path to the JSON export (an array of payout accounts)' })
  declare file: string

  async run() {
    let rows: LegacyPayoutRow[]
    try {
      rows = JSON.parse(await readFile(this.file, 'utf8'))
      if (!Array.isArray(rows)) throw new Error('expected a JSON array')
    } catch (error) {
      this.logger.error(`Could not read ${this.file}: ${(error as Error).message}`)
      this.exitCode = 1
      return
    }

    let summary
    try {
      summary = await importLegacyPayoutAccounts(rows)
    } catch (error) {
      if (error instanceof LegacyPayoutImportAlreadyRunError) {
        this.logger.error(error.message)
        this.exitCode = 1
        return
      }
      throw error
    }

    this.logger.info(
      `${summary.rows} rows in the file, ${summary.imported} imported, ${summary.skipped.length} skipped`
    )
    for (const skipped of summary.skipped) {
      this.logger.warning(
        `Row ${skipped.row} (${skipped.email ?? 'no email'}) skipped: ${skipped.reason}`
      )
    }
    for (const dropped of summary.dropped) {
      this.logger.warning(
        `Row ${dropped.row} (${dropped.email}) imported without its ${dropped.part === 'stripe' ? 'Stripe account' : 'PayPal email'}: ${dropped.reason}`
      )
    }
    if (summary.imported === 0) {
      this.logger.error(
        'Nothing was imported, so the server still will not start in production - check the export.'
      )
      this.exitCode = 1
    }
  }
}

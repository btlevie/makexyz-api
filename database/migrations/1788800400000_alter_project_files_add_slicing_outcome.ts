import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Why slicing failed, and whether a part is too big for the printer.
 *
 * failure_reason is a short code the slicer sends with a failed result
 * (SLICING_FAILURE_REASONS); the quote page picks its message from it. Null
 * for files that didn't fail and for failures reported before the slicer sent
 * codes. failure_detail is the slicer's raw error text, for staff only: it can
 * hold slicer output and internal paths, so it never reaches the customer.
 *
 * exceeds_build_volume: the slicer measured the part but skipped slicing it
 * because it doesn't fit the printer. The part is left unpriced, so it goes
 * through the same review flow as SLA/SLS parts (priceLine).
 */
export default class extends BaseSchema {
  protected tableName = 'project_files'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('failure_reason').nullable()
      table.text('failure_detail').nullable()
      table.boolean('exceeds_build_volume').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('failure_reason')
      table.dropColumn('failure_detail')
      table.dropColumn('exceeds_build_volume')
    })
  }
}

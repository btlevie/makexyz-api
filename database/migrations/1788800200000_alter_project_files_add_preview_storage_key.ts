import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Where the STL the quote page's 3D viewer draws lives in S3, for uploads that
 * aren't already STL: the slicer saves its converted copy once, on the first
 * slice after upload (sqs_service.ts sends needsPreview), and reports the key
 * back. Null for .stl uploads - the original file is the preview - and for
 * files sliced before this existed. Survives a technology change: the mesh is
 * the same. Served through GET files/:uuid/preview as a signed link.
 */
export default class extends BaseSchema {
  protected tableName = 'project_files'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('preview_storage_key').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('preview_storage_key')
    })
  }
}

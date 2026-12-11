import { ProjectFileSchema } from '#database/schema'
import { belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import ProjectFileSliceVariant from '#models/project_file_slice_variant'
import Material from '#models/material'
import MaterialColor from '#models/material_color'
import Project from '#models/project'
import type { SlicingFailureReason } from '#validators/project_file'

export default class ProjectFile extends ProjectFileSchema {
  /** Why slicing failed (a code from the slicer); null unless status is 'failed'. */
  declare failureReason: SlicingFailureReason | null

  /**
   * Measured, but too big for the printer: not sliced, and left unpriced so it
   * goes to the team for review. Coerced on read - SQLite (tests) returns 0/1.
   */
  @column({ consume: (value: unknown) => Boolean(value) })
  declare exceedsBuildVolume: boolean

  @hasMany(() => ProjectFileSliceVariant)
  declare sliceVariants: HasMany<typeof ProjectFileSliceVariant>

  @belongsTo(() => Material)
  declare material: BelongsTo<typeof Material>

  @belongsTo(() => MaterialColor, { foreignKey: 'colorId' })
  declare color: BelongsTo<typeof MaterialColor>

  @belongsTo(() => Project)
  declare project: BelongsTo<typeof Project>
}

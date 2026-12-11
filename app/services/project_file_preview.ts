import type ProjectFile from '#models/project_file'

/**
 * The S3 key of the STL the quote page's 3D viewer draws: the slicer's
 * converted copy, or the original upload when that was already an STL (which
 * also covers STL parts sliced before previews existed). Null when there is no
 * mesh to show yet - e.g. a STEP file still waiting for its first slice.
 */
export function previewKeyFor(projectFile: ProjectFile): string | null {
  if (projectFile.previewStorageKey) return projectFile.previewStorageKey
  if (projectFile.fileStorageKey.toLowerCase().endsWith('.stl')) return projectFile.fileStorageKey
  return null
}

import { extname } from 'node:path'
import type { HttpContext } from '@adonisjs/core/http'
import type { MultipartFile } from '@adonisjs/core/bodyparser'

/**
 * Gives every uploaded file an extension before validation.
 *
 * The bodyparser reads an extension from the file's first bytes when the
 * extension is one `file-type` knows (STL is), and only falls back to the
 * file name after 4100 bytes without a match. A small binary STL (an 80-byte
 * header of anything, then the triangles) ends before that, so its `extname`
 * stays undefined and validation rejects it as "Invalid file extension
 * undefined". Take the extension from the file name in that case, the same as
 * the bodyparser's own fallback.
 */
export function fillMissingExtnames(request: HttpContext['request']) {
  const files = Object.values(request.allFiles()).flat() as MultipartFile[]
  for (const file of files) {
    if (file.extname) continue
    const fromName = extname(file.clientName).replace(/^\./, '').toLowerCase()
    if (fromName) file.extname = fromName
  }
}

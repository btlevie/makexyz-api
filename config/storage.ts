/**
 * Top-level S3 prefixes, one per kind of file, so each can have its own
 * bucket-policy, malware-scanning and CDN rules:
 *
 *   ${S3_FILE_STORAGE_KEY}/<project>/...     project files (3D models, gcode, previews)
 *   conversations/<conversation>/<file>      message attachments, once scanned
 *   quarantine/conversations/...             attachments before scanning
 *   quarantine/vendors/<vendor>/images/...   vendor images before scanning
 *   public/vendors/<vendor>/images/...       approved vendor images (public read)
 *   tax-forms/<vendor>/<document>.pdf        vendor W-9 / W-8 forms
 *
 * Project files keep S3_FILE_STORAGE_KEY as their prefix; everything else is
 * fixed here. Every record stores its full key, so changing a prefix only
 * affects new uploads. Never serve or presign anything under `quarantine/`.
 */
const storageConfig = {
  conversationsPrefix: 'conversations',
  /** One prefix for every unscanned upload - GuardDuty Malware Protection is scoped to it. */
  quarantinePrefix: 'quarantine',
  /** Public-read (e.g. behind CloudFront, PUBLIC_ASSET_BASE_URL). Only checked, re-encoded images. */
  publicPrefix: 'public',
  taxFormsPrefix: 'tax-forms',
}

export default storageConfig

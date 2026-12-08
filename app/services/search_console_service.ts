/**
 * Google Search Console page metrics for city-page scoring
 * (docs/plans/manual_quotes.md, 2g) - a port of the legacy xyz/apis/gsc.py.
 * Search Console is the one view of demand that hasn't reached the site yet.
 *
 * - Auth is a service account added to the property as a "Restricted" user.
 *   Its JSON key arrives base64'd in GSC_SERVICE_ACCOUNT_KEY_BASE64 (a
 *   secret); the OAuth token is minted by signing a JWT with node:crypto, so
 *   no Google client library is needed.
 * - searchanalytics.query by `page`, paged 25,000 rows at a time, for a
 *   window ending 2 days back (Google's reporting lag).
 * - "Not configured" and "the call failed" are kept distinct from zero
 *   demand: the scoring job then keeps each page's previous numbers.
 * - pageMetricsBySlug keeps city-page paths (CITY_PAGE pathPrefix) and folds
 *   legacy ZIP-suffixed slugs (`Tacoma-WA-98465`) into their city.
 */
import { createSign } from 'node:crypto'
import logger from '@adonisjs/core/services/logger'
import type { DateTime } from 'luxon'
import vendorSearchConfig from '#config/vendor_search'
import env from '#start/env'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly'
const API = 'https://www.googleapis.com/webmasters/v3/sites'
const ROW_LIMIT = 25_000
const TIMEOUT_MS = 30_000
export const DEFAULT_GSC_SITE_URL = 'sc-domain:makexyz.com'

export interface PageMetricsRow {
  /** The page's full URL as Search Console reports it (or a path). */
  page: string
  clicks: number
  impressions: number
}

export type PageMetricsResult =
  | { status: 'ok'; rows: PageMetricsRow[] }
  | { status: 'unconfigured' }
  | { status: 'failed'; error: string }

export interface SearchConsoleClient {
  pageMetrics(start: DateTime, end: DateTime): Promise<PageMetricsResult>
}

/* ------------------------------------------------------------------------ */
/* Mapping paths to city pages                                                */
/* ------------------------------------------------------------------------ */

/**
 * The city-page slug a URL or path points at, or null when it isn't a city
 * page. Lowercased; a trailing ZIP (`tacoma-wa-98465`, `-98465-1234`) folds
 * into the city's slug, like legacy.
 */
export function slugFromPath(urlOrPath: string, prefix = vendorSearchConfig.cityPages.pathPrefix) {
  let path = urlOrPath.trim()
  try {
    if (/^https?:\/\//i.test(path)) path = new URL(path).pathname
  } catch {
    return null
  }
  path = path.split(/[?#]/)[0]
  if (!path.toLowerCase().startsWith(prefix.toLowerCase())) return null
  const slug = decodeURIComponent(path.slice(prefix.length)).replace(/\/+$/, '').toLowerCase()
  if (!slug || slug.includes('/')) return null
  return slug.replace(/-\d{5}(-\d{4})?$/, '') || null
}

/** Clicks and impressions per city-page slug, summed across URL variants. */
export function pageMetricsBySlug(
  rows: PageMetricsRow[]
): Map<string, { clicks: number; impressions: number }> {
  const bySlug = new Map<string, { clicks: number; impressions: number }>()
  for (const row of rows) {
    const slug = slugFromPath(row.page)
    if (!slug) continue
    const current = bySlug.get(slug) ?? { clicks: 0, impressions: 0 }
    current.clicks += row.clicks
    current.impressions += row.impressions
    bySlug.set(slug, current)
  }
  return bySlug
}

/** Splits one CSV line, honoring double-quoted fields with "" escapes. */
function csvFields(line: string): string[] {
  const fields: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        field += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        field += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      fields.push(field)
      field = ''
    } else {
      field += char
    }
  }
  fields.push(field)
  return fields.map((value) => value.trim())
}

function toNumber(value: string | undefined): number {
  const parsed = Number((value ?? '').replace(/[,\s%]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Parses Search Console's "Pages" export (columns "Top pages", "Clicks",
 * "Impressions", ...) - the manual fallback when the API isn't configured.
 */
export function parseSearchConsoleCsv(text: string): PageMetricsRow[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim())
  if (lines.length === 0) return []
  const header = csvFields(lines[0]).map((name) => name.toLowerCase())
  const pageIndex = header.findIndex((name) => name.includes('page'))
  const clicksIndex = header.indexOf('clicks')
  const impressionsIndex = header.indexOf('impressions')
  if (pageIndex < 0 || clicksIndex < 0 || impressionsIndex < 0) {
    throw new Error('Expected a Search Console "Pages" export with Page, Clicks and Impressions')
  }
  return lines.slice(1).map((line) => {
    const fields = csvFields(line)
    return {
      page: fields[pageIndex] ?? '',
      clicks: toNumber(fields[clicksIndex]),
      impressions: toNumber(fields[impressionsIndex]),
    }
  })
}

/* ------------------------------------------------------------------------ */
/* The API                                                                    */
/* ------------------------------------------------------------------------ */

interface ServiceAccountKey {
  client_email: string
  private_key: string
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

export class GoogleSearchConsoleClient implements SearchConsoleClient {
  constructor(
    private readonly keyBase64: string | undefined = env.get('GSC_SERVICE_ACCOUNT_KEY_BASE64'),
    private readonly siteUrl: string = env.get('GSC_SITE_URL') || DEFAULT_GSC_SITE_URL
  ) {}

  private key(): ServiceAccountKey | null {
    if (!this.keyBase64) return null
    const parsed = JSON.parse(Buffer.from(this.keyBase64, 'base64').toString('utf8'))
    if (!parsed.client_email || !parsed.private_key) {
      throw new Error('GSC_SERVICE_ACCOUNT_KEY_BASE64 is not a service account key')
    }
    return parsed
  }

  /** OAuth2 JWT-bearer grant: an RS256-signed assertion exchanged for an access token. */
  private async accessToken(key: ServiceAccountKey): Promise<string> {
    const now = Math.floor(Date.now() / 1000)
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    const claims = base64Url(
      JSON.stringify({
        iss: key.client_email,
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      })
    )
    const signer = createSign('RSA-SHA256')
    signer.update(`${header}.${claims}`)
    const signature = base64Url(signer.sign(key.private_key))
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      throw new Error(`Google token request failed (${response.status})`)
    }
    return ((await response.json()) as { access_token: string }).access_token
  }

  async pageMetrics(start: DateTime, end: DateTime): Promise<PageMetricsResult> {
    let key: ServiceAccountKey | null
    try {
      key = this.key()
    } catch (error) {
      return { status: 'failed', error: String(error) }
    }
    if (!key) return { status: 'unconfigured' }

    try {
      const token = await this.accessToken(key)
      const rows: PageMetricsRow[] = []
      for (let startRow = 0; ; startRow += ROW_LIMIT) {
        const response = await fetch(
          `${API}/${encodeURIComponent(this.siteUrl)}/searchAnalytics/query`,
          {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              startDate: start.toISODate(),
              endDate: end.toISODate(),
              dimensions: ['page'],
              rowLimit: ROW_LIMIT,
              startRow,
            }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          }
        )
        if (!response.ok) {
          // 403 is most often the wrong property form (domain vs URL prefix).
          throw new Error(`Search Console query failed (${response.status})`)
        }
        const body = (await response.json()) as {
          rows?: { keys: string[]; clicks: number; impressions: number }[]
        }
        const page = body.rows ?? []
        rows.push(
          ...page.map((row) => ({
            page: row.keys[0],
            clicks: row.clicks,
            impressions: row.impressions,
          }))
        )
        if (page.length < ROW_LIMIT) break
      }
      return { status: 'ok', rows }
    } catch (error) {
      logger.warn({ error: String(error) }, 'Search Console fetch failed')
      return { status: 'failed', error: String(error) }
    }
  }
}

/** In-memory stand-in for tests: unconfigured unless given rows or told to fail. */
export class FakeSearchConsoleClient implements SearchConsoleClient {
  rows: PageMetricsRow[] | null = null
  failing = false
  readonly requests: { start: string; end: string }[] = []

  async pageMetrics(start: DateTime, end: DateTime): Promise<PageMetricsResult> {
    this.requests.push({ start: start.toISODate()!, end: end.toISODate()! })
    if (this.failing) return { status: 'failed', error: 'Search Console unavailable (fake)' }
    if (!this.rows) return { status: 'unconfigured' }
    return { status: 'ok', rows: this.rows }
  }

  reset() {
    this.rows = null
    this.failing = false
    this.requests.length = 0
  }
}

export const fakeSearchConsoleClient = new FakeSearchConsoleClient()

let client: SearchConsoleClient | null = null

export function getSearchConsoleClient(): SearchConsoleClient {
  if (env.get('NODE_ENV') === 'test') return fakeSearchConsoleClient
  client ??= new GoogleSearchConsoleClient()
  return client
}

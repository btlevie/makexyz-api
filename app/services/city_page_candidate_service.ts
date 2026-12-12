/**
 * Growing the city-page table from search demand (docs/plans/manual_quotes.md,
 * 2g) - the legacy LocationCandidate / location_candidates_digest:
 *
 * - detectCandidates: searches from the last 90 days that resolved to no city
 *   page are grouped by the place searched (its city's Google place ID, else
 *   city + state + country). A place searched by at least 5 distinct sessions
 *   becomes a candidate, remembering the indexable page those searches
 *   snapped to, a few sample queries and the postal codes searched.
 * - sendCandidatesDigest (weekly): emails admins the new candidates, grouped
 *   by that nearby page, and reminds them of ones still open after 30 days.
 * - actionCandidate / dismissCandidate: an admin creates the city page (with
 *   its postal codes) or dismisses the candidate.
 *
 * Candidates are keyed by place, not by the page they snapped to, so two
 * towns near the same city are two candidates - the digest names the exact
 * places worth adding.
 */
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import vendorSearchConfig from '#config/vendor_search'
import LocationCandidatesDigestNotification, {
  type CandidateDigestGroup,
} from '#mails/location_candidates_digest_notification'
import LocationCandidate from '#models/location_candidate'
import SearchEvent from '#models/search_event'
import type ServiceLocation from '#models/service_location'
import {
  addPostalCode,
  createCityPage,
  findByCity,
  findByPlaceId,
} from '#services/service_location_service'
import { activeAdminUsers } from '#services/identity_service'

const config = vendorSearchConfig.cityPages.candidates

export class CandidateNotActionableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CandidateNotActionableError'
  }
}

/** One key per searched place: its city's place ID when known, else its names. */
export function placeKeyFor(event: {
  localityPlaceId: string | null
  city: string | null
  state: string | null
  country: string | null
}): string | null {
  if (event.localityPlaceId) return `place:${event.localityPlaceId}`
  if (!event.city || !event.country) return null
  return ['city', event.country, event.state ?? '', event.city]
    .map((part) => part.trim().toLowerCase())
    .join('|')
}

function mostCommon<T>(values: T[]): T | null {
  const counts = new Map<T, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  let best: T | null = null
  let bestCount = 0
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value
      bestCount = count
    }
  }
  return best
}

/**
 * Finds places with demand and no page, creating or refreshing their
 * candidates. Dismissed and actioned candidates keep their status (their
 * counts still update). A place that has since got a page is skipped.
 */
export async function detectCandidates(now = DateTime.now()): Promise<number> {
  const since = now.minus({ days: config.windowDays })
  const events = await SearchEvent.query()
    .whereNull('matchedLocationId')
    .whereNotNull('city')
    .whereNotNull('country')
    .where('createdAt', '>=', since.toSQL()!)
    .orderBy('id', 'asc')

  const groups = new Map<string, SearchEvent[]>()
  for (const event of events) {
    const key = placeKeyFor(event)
    if (!key) continue
    const group = groups.get(key) ?? []
    group.push(event)
    groups.set(key, group)
  }

  let touched = 0
  for (const [placeKey, group] of groups) {
    const sessions = new Set(group.map((event) => event.sessionKey ?? `event-${event.id}`))
    if (sessions.size < config.minSessions) continue

    const latest = group[group.length - 1]
    const page =
      (await findByPlaceId(latest.localityPlaceId)) ??
      (await findByCity(latest.city, latest.state, latest.country))
    if (page) continue

    const values = {
      localityPlaceId: latest.localityPlaceId,
      city: latest.city!,
      state: latest.state,
      country: latest.country!.toUpperCase(),
      canonicalLocationId: mostCommon(
        group.map((event) => event.canonicalLocationId).filter((id): id is number => id !== null)
      ),
      searchCount: group.length,
      sessionCount: sessions.size,
      sampleQueries: [
        ...new Set(
          group.map((event) => event.rawQuery).filter((query): query is string => !!query)
        ),
      ].slice(-config.sampleQueries),
      postalCodes: [
        ...new Set(group.map((event) => event.postalCode).filter((code): code is string => !!code)),
      ].slice(0, config.postalCodes),
      lastSeenAt: latest.createdAt ?? now,
    }
    const existing = await LocationCandidate.findBy('placeKey', placeKey)
    if (existing) {
      existing.merge(values)
      await existing.save()
    } else {
      await LocationCandidate.create({
        uuid: string.uuid(),
        placeKey,
        status: 'new',
        firstDetectedAt: group[0].createdAt ?? now,
        ...values,
      })
    }
    touched++
  }
  return touched
}

function placeName(candidate: Pick<LocationCandidate, 'city' | 'state' | 'country'>) {
  return [candidate.city, candidate.state, candidate.country].filter(Boolean).join(', ')
}

/**
 * Weekly: detects candidates, then emails every admin the new ones and the
 * ones still open past the reminder interval, grouped by the nearby city
 * page. No email when there's nothing to say. Mail is best effort.
 */
export async function sendCandidatesDigest(now = DateTime.now()): Promise<number> {
  await detectCandidates(now)
  const remindBefore = now.minus({ days: config.remindAfterDays })
  const due = await LocationCandidate.query()
    .where((query) =>
      query
        .where('status', 'new')
        .orWhere((inner) =>
          inner.where('status', 'notified').where('notifiedAt', '<', remindBefore.toSQL()!)
        )
    )
    .preload('canonicalLocation')
    .orderBy('sessionCount', 'desc')
  if (due.length === 0) return 0

  const byPage = new Map<string, CandidateDigestGroup>()
  for (const candidate of due) {
    const page = candidate.canonicalLocation
    const key = page ? page.slug : ''
    const group = byPage.get(key) ?? {
      nearestPage: page ? placeName(page) : null,
      candidates: [],
    }
    group.candidates.push({
      place: placeName(candidate),
      sessions: candidate.sessionCount,
      searches: candidate.searchCount,
      sampleQueries: candidate.sampleQueries ?? [],
      reminder: candidate.status === 'notified',
    })
    byPage.set(key, group)
  }
  const groups = [...byPage.values()].sort((a, b) =>
    a.nearestPage === null
      ? 1
      : b.nearestPage === null
        ? -1
        : a.nearestPage.localeCompare(b.nearestPage)
  )

  const admins = await activeAdminUsers()
  for (const admin of admins) {
    try {
      await mail.send(new LocationCandidatesDigestNotification(admin.email, groups))
    } catch (error) {
      logger.error(
        { adminId: admin.id, error: String(error) },
        'Failed to send the candidate digest'
      )
    }
  }
  await LocationCandidate.query()
    .whereIn(
      'id',
      due.map((candidate) => candidate.id)
    )
    .update({ status: 'notified', notified_at: now.toSQL(), updated_at: now.toSQL() })
  return due.length
}

/**
 * An admin turns a candidate into a city page: created non-indexable (the
 * scoring job decides), keyed by the place's Google place ID, with the
 * postal codes its searches named. The candidate is marked actioned.
 */
export async function actionCandidate(
  candidate: LocationCandidate,
  options: { slug?: string | null } = {}
): Promise<ServiceLocation> {
  if (candidate.status === 'actioned') {
    throw new CandidateNotActionableError('This candidate already has a city page')
  }
  return db.transaction(async (trx) => {
    const page = await createCityPage(
      {
        city: candidate.city,
        state: candidate.state,
        country: candidate.country,
        placeId: candidate.localityPlaceId,
        slug: options.slug,
      },
      trx
    )
    for (const postalCode of candidate.postalCodes ?? []) {
      await addPostalCode(page, candidate.country, postalCode, trx)
    }
    candidate.useTransaction(trx)
    candidate.merge({ status: 'actioned', actionedLocationId: page.id })
    await candidate.save()
    return page
  })
}

export async function dismissCandidate(candidate: LocationCandidate): Promise<LocationCandidate> {
  if (candidate.status === 'actioned') {
    throw new CandidateNotActionableError('This candidate already has a city page')
  }
  candidate.status = 'dismissed'
  await candidate.save()
  return candidate
}

import type { HttpContext } from '@adonisjs/core/http'
import LocationCandidate from '#models/location_candidate'
import { isAdmin } from '#services/project_grant_service'
import {
  actionCandidate,
  CandidateNotActionableError,
  dismissCandidate,
} from '#services/city_page_candidate_service'
import { CityPageExistsError } from '#services/service_location_service'
import LocationCandidateTransformer from '#transformers/location_candidate_transformer'
import { publicLocation } from '#transformers/service_location_transformer'
import {
  actionLocationCandidateValidator,
  LOCATION_CANDIDATE_STATUSES,
} from '#validators/location_candidate'

/**
 * Admin side of the city-page loop (docs/plans/manual_quotes.md, 2g): places
 * people searched with no city page, which an admin turns into a page or
 * dismisses. Same manual isAdmin() check as the other admin controllers.
 */
export default class AdminLocationCandidatesController {
  /** GET /v1/admin/location-candidates?status= - most-searched first. */
  async index(ctx: HttpContext) {
    const { request, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const status = request.input('status')
    if (
      status !== undefined &&
      !(LOCATION_CANDIDATE_STATUSES as readonly string[]).includes(status)
    ) {
      return response.unprocessableEntity({
        error: `status must be one of ${LOCATION_CANDIDATE_STATUSES.join(', ')}`,
      })
    }
    const candidates = await LocationCandidate.query()
      .if(status, (query) => query.where('status', status))
      .preload('canonicalLocation')
      .preload('actionedLocation')
      .orderBy('sessionCount', 'desc')
      .limit(500)
    return await serialize(LocationCandidateTransformer.transform(candidates))
  }

  /** POST /v1/admin/location-candidates/:uuid/action - creates the city page (optionally with a chosen slug). */
  async action(ctx: HttpContext) {
    const { params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const { slug } = await request.validateUsing(actionLocationCandidateValidator)
    const candidate = await LocationCandidate.findBy('uuid', params.uuid)
    if (!candidate) {
      return response.notFound({ error: 'Candidate not found' })
    }
    try {
      const page = await actionCandidate(candidate, { slug })
      await candidate.load('canonicalLocation')
      await candidate.load('actionedLocation')
      return await serialize({
        candidate: LocationCandidateTransformer.transform(candidate),
        location: publicLocation(page),
      })
    } catch (error) {
      if (error instanceof CandidateNotActionableError || error instanceof CityPageExistsError) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
  }

  async dismiss(ctx: HttpContext) {
    const { params, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const candidate = await LocationCandidate.findBy('uuid', params.uuid)
    if (!candidate) {
      return response.notFound({ error: 'Candidate not found' })
    }
    try {
      await dismissCandidate(candidate)
    } catch (error) {
      if (error instanceof CandidateNotActionableError) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
    await candidate.load('canonicalLocation')
    await candidate.load('actionedLocation')
    return await serialize(LocationCandidateTransformer.transform(candidate))
  }
}

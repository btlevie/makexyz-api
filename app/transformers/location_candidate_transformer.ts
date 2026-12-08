import { BaseTransformer } from '@adonisjs/core/transformers'
import type LocationCandidate from '#models/location_candidate'
import { publicLocation } from '#transformers/service_location_transformer'

/** A city-page candidate for admins. Needs `canonicalLocation` and `actionedLocation` preloaded. */
export default class LocationCandidateTransformer extends BaseTransformer<LocationCandidate> {
  toObject() {
    const candidate = this.resource
    return {
      uuid: candidate.uuid,
      city: candidate.city,
      state: candidate.state,
      country: candidate.country,
      status: candidate.status,
      searchCount: candidate.searchCount,
      sessionCount: candidate.sessionCount,
      sampleQueries: candidate.sampleQueries ?? [],
      postalCodes: candidate.postalCodes ?? [],
      nearestCityPage: candidate.canonicalLocation
        ? publicLocation(candidate.canonicalLocation)
        : null,
      createdCityPage: candidate.actionedLocation
        ? publicLocation(candidate.actionedLocation)
        : null,
      firstDetectedAt: candidate.firstDetectedAt,
      lastSeenAt: candidate.lastSeenAt,
      notifiedAt: candidate.notifiedAt,
    }
  }
}

import { BaseMail } from '@adonisjs/mail'
import { paragraph, renderEmail, subheading, table } from '#mails/layout'

export interface CandidateDigestEntry {
  place: string
  sessions: number
  searches: number
  sampleQueries: string[]
  reminder: boolean
}

export interface CandidateDigestGroup {
  /** The indexable city page these searches snapped to, or null. */
  nearestPage: string | null
  candidates: CandidateDigestEntry[]
}

/**
 * The weekly note to admins listing places people searched that have no city
 * page yet - the legacy location_candidates_digest. See
 * city_page_candidate_service.ts.
 */
export default class LocationCandidatesDigestNotification extends BaseMail {
  subject = 'MakeXYZ: places customers searched that have no city page'

  constructor(
    private email: string,
    private groups: CandidateDigestGroup[]
  ) {
    super()
  }

  prepare() {
    const lines: string[] = [
      'These places had real search demand in the last 90 days but no city page of their own.',
      'Create a page from a candidate (POST /v1/admin/location-candidates/:uuid/action) or dismiss it.',
      '',
    ]
    for (const group of this.groups) {
      lines.push(group.nearestPage ? `Near ${group.nearestPage}:` : 'Not near any city page:')
      for (const entry of group.candidates) {
        const queries = entry.sampleQueries.length
          ? ` - e.g. ${entry.sampleQueries.map((query) => `"${query}"`).join(', ')}`
          : ''
        lines.push(
          `- ${entry.place}: ${entry.sessions} visitors, ${entry.searches} searches${
            entry.reminder ? ' (reminder)' : ''
          }${queries}`
        )
      }
      lines.push('')
    }
    this.message.to(this.email)
    this.message.text(lines.join('\n').trimEnd())
    renderEmail(this.message, {
      heading: 'Searched places with no city page',
      preheader: 'Places with real search demand in the last 90 days but no city page.',
      body: [
        paragraph(
          'These places had real search demand in the last 90 days but no city page of their own. Create a page from a candidate or dismiss it in the admin portal.'
        ),
        ...this.groups.flatMap((group) => [
          subheading(group.nearestPage ? `Near ${group.nearestPage}` : 'Not near any city page'),
          table(
            [
              { label: 'Place' },
              { label: 'Visitors', align: 'right' },
              { label: 'Searches', align: 'right' },
              { label: 'Example searches' },
            ],
            group.candidates.map((entry) => [
              entry.reminder ? `${entry.place} (reminder)` : entry.place,
              String(entry.sessions),
              String(entry.searches),
              entry.sampleQueries.map((query) => `"${query}"`).join(', ') || '—',
            ])
          ),
        ]),
      ],
      footnote: 'Sent to MakeXYZ admins once a week.',
    })
  }
}

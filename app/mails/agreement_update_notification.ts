import { BaseMail } from '@adonisjs/mail'
import type { DateTime } from 'luxon'
import { button, fallbackLink, paragraph, renderEmail } from '#mails/layout'

export type AgreementNoticeKind = 'notice' | 'date_moved_earlier' | 'reminder'

/**
 * Asks a vendor to accept a new vendor agreement version - sent by the
 * NotifyAgreementUpdate job (agreement_notice_service.ts). See
 * docs/VENDOR_ONBOARDING.md › Agreement versions.
 *
 * - `notice`: once per version.
 * - `date_moved_earlier`: the effective date moved earlier than the vendor
 *   was told.
 * - `reminder`: a few days before the effective date, if still not accepted.
 *
 * `effectiveAt` null means the version is already in effect.
 */
export default class AgreementUpdateNotification extends BaseMail {
  subject: string

  constructor(
    private email: string,
    readonly kind: AgreementNoticeKind,
    readonly version: string,
    readonly effectiveAt: DateTime | null,
    /** The frontend agreement page - always absolute. */
    readonly actionUrl: string,
    /** For `date_moved_earlier`: the date the vendor was told before (null = never had one). */
    readonly previousEffectiveAt: DateTime | null = null
  ) {
    super()
    this.subject =
      kind === 'reminder'
        ? 'Reminder: accept the updated MakeXYZ vendor agreement'
        : kind === 'date_moved_earlier'
          ? 'The updated MakeXYZ vendor agreement takes effect sooner'
          : 'Please accept the updated MakeXYZ vendor agreement'
  }

  private static format(date: DateTime): string {
    return date.setZone('utc').toFormat('LLLL d, yyyy')
  }

  /** Whether the version still has a date in the future. */
  private get upcoming(): boolean {
    return this.effectiveAt !== null && this.effectiveAt.toMillis() > Date.now()
  }

  private lines(): { intro: string; action: string } {
    const when = this.upcoming
      ? `on ${AgreementUpdateNotification.format(this.effectiveAt!)}`
      : 'now'
    if (this.kind === 'reminder') {
      return {
        intro: `This is a reminder that version ${this.version} of the MakeXYZ vendor agreement takes effect ${when}, and you haven't accepted it yet.`,
        action:
          'Accept it before then to keep accepting orders and sending quotes. Orders you have already accepted are not affected.',
      }
    }
    if (this.kind === 'date_moved_earlier') {
      // Only ever sent when the vendor had been given a date, so it's set.
      const before = this.previousEffectiveAt
        ? AgreementUpdateNotification.format(this.previousEffectiveAt)
        : 'the date we gave you'
      return this.upcoming
        ? {
            intro: `Version ${this.version} of the MakeXYZ vendor agreement now takes effect sooner: ${when} instead of ${before}.`,
            action:
              'Accept it before then to keep accepting orders and sending quotes. Orders you have already accepted are not affected.',
          }
        : {
            intro: `Version ${this.version} of the MakeXYZ vendor agreement is now in effect, earlier than ${before}.`,
            action:
              'Accept it now to keep accepting orders and sending quotes. Orders you have already accepted are not affected.',
          }
    }
    return {
      intro: this.upcoming
        ? `We've published version ${this.version} of the MakeXYZ vendor agreement. It takes effect ${when}.`
        : `We've published version ${this.version} of the MakeXYZ vendor agreement, and it is now in effect.`,
      action: this.upcoming
        ? 'Please read and accept it before then to keep accepting orders and sending quotes. Orders you have already accepted are not affected.'
        : 'Please read and accept it now to keep accepting orders and sending quotes. Orders you have already accepted are not affected.',
    }
  }

  prepare() {
    this.message.to(this.email)
    const { intro, action } = this.lines()
    const footnote =
      "You're receiving this because you're a MakeXYZ manufacturing partner and haven't accepted the current vendor agreement yet."

    this.message.text([intro, '', action, '', this.actionUrl, '', footnote].join('\n'))
    renderEmail(this.message, {
      heading: 'Updated vendor agreement',
      preheader: intro,
      body: [
        paragraph(intro),
        paragraph(action),
        button('Review and accept', this.actionUrl),
        fallbackLink(this.actionUrl),
      ],
      footnote,
    })
  }
}

import { BaseMail } from '@adonisjs/mail'
import { button, list, paragraph, renderEmail, subheading } from '#mails/layout'

export interface DigestCounts {
  /** Messages a sender is waiting on (held for a person). */
  waiting: number
  oldestWaitingHours: number | null
  bySource: Record<string, number>
}

/**
 * The daily note to admins when people are waiting on moderation (D8:
 * best-effort review, no set response time - so a nudge rather than a pager).
 * See moderation_digest_service.ts.
 */
export default class ModerationDigestNotification extends BaseMail {
  subject = 'MakeXYZ moderation: messages waiting for review'

  constructor(
    private email: string,
    private counts: DigestCounts,
    private queueUrl: string | null
  ) {
    super()
  }

  prepare() {
    const { waiting, oldestWaitingHours, bySource } = this.counts
    const lines = [
      `${waiting} message(s) are held for review - their senders are waiting.`,
      oldestWaitingHours !== null ? `The oldest has waited ${oldestWaitingHours} hour(s).` : '',
      '',
      'Open cases by source:',
      ...Object.entries(bySource).map(([source, count]) => `- ${source}: ${count}`),
      '',
      this.queueUrl
        ? `Review queue: ${this.queueUrl}`
        : 'Review them in the admin moderation queue.',
    ].filter((line, index, all) => line !== '' || all[index - 1] !== '')
    this.message.to(this.email)
    this.message.text(lines.join('\n'))
    renderEmail(this.message, {
      heading: 'Messages waiting for review',
      preheader: `${waiting} message(s) are held for review.`,
      body: [
        paragraph(`${waiting} message(s) are held for review - their senders are waiting.`),
        ...(oldestWaitingHours !== null
          ? [paragraph(`The oldest has waited ${oldestWaitingHours} hour(s).`, { muted: true })]
          : []),
        subheading('Open cases by source'),
        list(Object.entries(bySource).map(([source, count]) => `${source}: ${count}`)),
        this.queueUrl
          ? button('Open the review queue', this.queueUrl)
          : paragraph('Review them in the admin moderation queue.'),
      ],
      footnote: 'Sent to MakeXYZ admins once a day while messages are waiting.',
    })
  }
}

import { BaseMail } from '@adonisjs/mail'

/**
 * Asks a customer to rate a delivered order (3, 7 and 14 days after
 * delivery, until they do) - see vendor_rating_service.ts#sendRatingRequests.
 */
export default class RatingRequestNotification extends BaseMail {
  subject: string

  constructor(
    private email: string,
    private orderNumber: string,
    private ratingUrl: string,
    private reminder: boolean
  ) {
    super()
    this.subject = reminder
      ? `Reminder: how did order ${orderNumber} go?`
      : `How did order ${orderNumber} go?`
  }

  prepare() {
    this.message.to(this.email)
    this.message.text(
      [
        `Your MakeXYZ order ${this.orderNumber} was delivered.`,
        '',
        'How did it go? A quick star rating helps other customers and the manufacturers who make their parts:',
        '',
        this.ratingUrl,
        '',
        this.reminder ? "This is a reminder - we won't ask more than three times." : '',
      ]
        .join('\n')
        .trimEnd()
    )
    this.message.html(
      [
        `<p>Your MakeXYZ order ${escapeHtml(this.orderNumber)} was delivered.</p>`,
        '<p>How did it go? A quick star rating helps other customers and the manufacturers who make their parts.</p>',
        `<p><a href="${escapeHtml(this.ratingUrl)}">Rate this order</a></p>`,
        this.reminder ? "<p>This is a reminder - we won't ask more than three times.</p>" : '',
      ].join('\n')
    )
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

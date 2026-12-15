import { BaseMail } from '@adonisjs/mail'
import { button, fallbackLink, paragraph, renderEmail } from '#mails/layout'

/**
 * Sent to an account holder's email when quotes or orders were placed under
 * it as a guest - the signed link is the proof that the account holder owns
 * the address. See guest_claim_service.ts.
 */
export default class GuestClaimNotification extends BaseMail {
  subject = 'Link your past MakeXYZ quotes and orders to your account'

  constructor(
    private email: string,
    private claimUrl: string
  ) {
    super()
  }

  prepare() {
    this.message.to(this.email)
    this.message.text(
      [
        'You have a MakeXYZ account with this email address.',
        '',
        'We found quotes or orders placed under this email without signing in.',
        'To see them in your account, sign in and open this link within 24 hours:',
        '',
        this.claimUrl,
        '',
        "If you don't have a MakeXYZ account, you can ignore this email - nothing is linked unless the link is opened while signed in to that account.",
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: 'Link your past quotes and orders',
      preheader: 'Add quotes and orders placed under this email to your account.',
      body: [
        paragraph(
          'We found quotes or orders placed under this email address without signing in. Link them to your MakeXYZ account to see them all in one place.'
        ),
        paragraph('Sign in, then open this link within 24 hours.', { muted: true }),
        button('Link my quotes and orders', this.claimUrl),
        fallbackLink(this.claimUrl),
      ],
      footnote:
        "If you don't have a MakeXYZ account, you can ignore this email - nothing is linked unless the link is opened while signed in to that account.",
    })
  }
}

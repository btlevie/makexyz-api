import { BaseMail } from '@adonisjs/mail'
import { button, fallbackLink, paragraph, renderEmail } from '#mails/layout'

/**
 * Sent on request so the account holder can prove they own the address - see
 * email_verification_service.ts. A verified email is required before a
 * customer can message vendors.
 */
export default class EmailVerificationNotification extends BaseMail {
  subject = 'Confirm your MakeXYZ email address'

  constructor(
    private email: string,
    private verifyUrl: string
  ) {
    super()
  }

  prepare() {
    this.message.to(this.email)
    this.message.text(
      [
        'Please confirm this is your email address for MakeXYZ.',
        '',
        'Sign in and open this link within 24 hours:',
        '',
        this.verifyUrl,
        '',
        "If you didn't create a MakeXYZ account, you can ignore this email.",
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: 'Confirm your email address',
      preheader: 'Confirm this is your email address for MakeXYZ.',
      body: [
        paragraph('Please confirm this is your email address for MakeXYZ.'),
        paragraph('Sign in, then open this link within 24 hours.', { muted: true }),
        button('Confirm my email address', this.verifyUrl),
        fallbackLink(this.verifyUrl),
      ],
      footnote: "If you didn't create a MakeXYZ account, you can ignore this email.",
    })
  }
}

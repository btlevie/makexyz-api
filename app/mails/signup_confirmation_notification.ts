import { BaseMail } from '@adonisjs/mail'
import { button, fallbackLink, paragraph, renderEmail } from '#mails/layout'

/**
 * Sent on signup - the account is only created once this link is opened, so
 * an email address can't be taken by someone who doesn't own it. See
 * signup_service.ts.
 */
export default class SignupConfirmationNotification extends BaseMail {
  subject = 'Confirm your email to finish creating your MakeXYZ account'

  constructor(
    private email: string,
    private confirmUrl: string
  ) {
    super()
  }

  prepare() {
    this.message.to(this.email)
    this.message.text(
      [
        'Thanks for signing up for MakeXYZ.',
        '',
        'Open this link within 24 hours to confirm your email and finish creating your account:',
        '',
        this.confirmUrl,
        '',
        "If you didn't sign up for MakeXYZ, you can ignore this email - no account is created without this link.",
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: 'Confirm your email',
      preheader: 'One click to finish creating your MakeXYZ account.',
      body: [
        paragraph('Thanks for signing up for MakeXYZ.'),
        paragraph(
          'Confirm your email address to finish creating your account. The link works for 24 hours.'
        ),
        button('Confirm my email', this.confirmUrl),
        fallbackLink(this.confirmUrl),
      ],
      footnote:
        "If you didn't sign up for MakeXYZ, you can ignore this email - no account is created without this link.",
    })
  }
}

import { BaseMail } from '@adonisjs/mail'
import { button, paragraph, renderEmail } from '#mails/layout'

/**
 * Sent instead of a signup link when the email already has an account. The
 * signup response is the same either way, so it never tells the person
 * submitting the form whether an address is registered - only the mailbox
 * owner finds out. See signup_service.ts.
 */
export default class AccountExistsNotification extends BaseMail {
  subject = 'You already have a MakeXYZ account'

  constructor(
    private email: string,
    private loginUrl: string | null
  ) {
    super()
  }

  prepare() {
    this.message.to(this.email)
    const signIn = this.loginUrl
      ? ['Sign in here instead:', '', this.loginUrl]
      : ['Sign in with this email address instead.']
    this.message.text(
      [
        'Someone tried to create a MakeXYZ account with this email address, but it already has one.',
        '',
        ...signIn,
        '',
        "If this wasn't you, you can ignore this email - nothing has changed on your account.",
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: 'You already have an account',
      preheader: 'This email address is already registered with MakeXYZ.',
      body: [
        paragraph(
          'Someone tried to create a MakeXYZ account with this email address, but it already has one.'
        ),
        this.loginUrl
          ? button('Sign in', this.loginUrl)
          : paragraph('Sign in with this email address instead.'),
      ],
      footnote:
        "If this wasn't you, you can ignore this email - nothing has changed on your account.",
    })
  }
}

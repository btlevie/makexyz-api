import { BaseMail } from '@adonisjs/mail'
import { button, fallbackLink, paragraph, renderEmail } from '#mails/layout'

/**
 * The invitation to join MakeXYZ, sent when an admin invites someone and on
 * every resend. See invitation_service.ts#issue and docs/VENDOR_ONBOARDING.md.
 *
 * - `vendor`: the link opens the invite page, which carries the signed link.
 *   An invitee who already has an account signs in there instead of choosing
 *   a password.
 * - `admin`: admin invites are accepted by Google sign-in on the admin
 *   portal, never on the invite page, so the link is the portal itself.
 */
export default class InvitationNotification extends BaseMail {
  subject: string

  constructor(
    private email: string,
    readonly role: 'vendor' | 'admin',
    /** The invite page URL (vendor) or the admin portal (admin) - always absolute. */
    readonly actionUrl: string,
    private existingAccount: boolean,
    private expiresInDays: number
  ) {
    super()
    this.subject =
      role === 'admin'
        ? "You've been invited to the MakeXYZ admin portal"
        : "You've been invited to manufacture with MakeXYZ"
  }

  prepare() {
    this.message.to(this.email)
    if (this.role === 'admin') {
      this.prepareAdmin()
    } else {
      this.prepareVendor()
    }
  }

  private prepareVendor() {
    const step = this.existingAccount
      ? 'You already have a MakeXYZ account with this email. Open the link and sign in to add a vendor profile to it.'
      : 'Open the link to create your account. After that, you can finish setting up your vendor profile.'
    const expiry = `The link works for ${this.expiresInDays} days.`
    const footnote =
      "You're receiving this because a MakeXYZ team member invited this email address. If you weren't expecting it, you can ignore this email: nothing is set up unless the link is used."

    this.message.text(
      [
        "You've been invited to join MakeXYZ as a manufacturing partner. Depending on what you offer, you'll receive 3D printing orders from MakeXYZ customers, and quote design, scanning and CNC work for them directly.",
        '',
        `${step} ${expiry}`,
        '',
        this.actionUrl,
        '',
        footnote,
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: 'Join MakeXYZ as a manufacturing partner',
      preheader:
        "You've been invited to take on 3D printing, design, scanning and CNC work through MakeXYZ.",
      body: [
        paragraph(
          "You've been invited to join MakeXYZ as a manufacturing partner. Depending on what you offer, you'll receive 3D printing orders from MakeXYZ customers, and quote design, scanning and CNC work for them directly."
        ),
        paragraph(step),
        paragraph(expiry, { muted: true }),
        button(this.existingAccount ? 'Sign in to accept' : 'Accept invitation', this.actionUrl),
        fallbackLink(this.actionUrl),
      ],
      footnote,
    })
  }

  private prepareAdmin() {
    const step = 'To accept, sign in to the admin portal with Google, using this email address.'
    const expiry = `The invitation is valid for ${this.expiresInDays} days.`
    const footnote =
      "You're receiving this because a MakeXYZ admin invited this email address. If you weren't expecting it, you can ignore this email."

    this.message.text(
      [
        "You've been invited to the MakeXYZ admin portal.",
        '',
        `${step} ${expiry}`,
        '',
        this.actionUrl,
        '',
        footnote,
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: 'Join the MakeXYZ admin portal',
      preheader: "You've been invited to the MakeXYZ admin portal.",
      body: [
        paragraph("You've been invited to the MakeXYZ admin portal."),
        paragraph(step),
        paragraph(expiry, { muted: true }),
        button('Sign in with Google', this.actionUrl),
        fallbackLink(this.actionUrl),
      ],
      footnote,
    })
  }
}

import { BaseMail } from '@adonisjs/mail'
import { notice, paragraph, renderEmail } from '#mails/layout'

/**
 * A moderator's warning to a customer or vendor about their messages - sent
 * privately, since a system message in the thread would be seen by the other
 * participant too. See moderation_case_service.ts#warnCaseSubject.
 */
export default class ModerationWarningNotification extends BaseMail {
  subject = 'A note about your MakeXYZ messages'

  constructor(
    private email: string,
    private warning: string
  ) {
    super()
  }

  prepare() {
    this.message.to(this.email)
    this.message.text(
      [
        'Our moderation team reviewed a message you sent on MakeXYZ.',
        '',
        this.warning,
        '',
        'Messages on MakeXYZ must stay on the platform: no contact details, no payment outside MakeXYZ, no advertising, and nothing abusive. Repeated problems can limit your messaging.',
        '',
        'If you think this is a mistake, reply to MakeXYZ support.',
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: 'A note about your messages',
      preheader: 'Our moderation team reviewed a message you sent on MakeXYZ.',
      body: [
        paragraph('Our moderation team reviewed a message you sent on MakeXYZ.'),
        notice(this.warning),
        paragraph(
          'Messages on MakeXYZ must stay on the platform: no contact details, no payment outside MakeXYZ, no advertising, and nothing abusive. Repeated problems can limit your messaging.'
        ),
      ],
      footnote: 'If you think this is a mistake, reply to MakeXYZ support.',
    })
  }
}

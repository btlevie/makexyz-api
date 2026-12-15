import { BaseMail } from '@adonisjs/mail'
import { button, paragraph, renderEmail, table } from '#mails/layout'

export type QuoteEmailLine = {
  name: string
  quantity: number
  /** USD with two decimals, or null for a part still waiting for review. */
  unitPrice: string | null
  total: string | null
}

export type QuoteEmailContent = {
  /** 'copy' - the customer asked for a copy; 'ready' - staff finished pricing it. */
  kind: 'copy' | 'ready'
  lines: QuoteEmailLine[]
  /** The grand total when shipping is chosen, else the parts subtotal. */
  amount: string | null
  amountIsTotal: boolean
  /** Opens the quote on any device for 30 days (a signed project grant). */
  link: string
}

const NEEDS_REVIEW = 'Needs review'

/**
 * An instant quote by email - see quote_email_service.ts. Prices are USD
 * only; the link carries the project grant, so it needs no account.
 */
export default class QuoteEmailNotification extends BaseMail {
  subject: string

  constructor(
    private email: string,
    private content: QuoteEmailContent
  ) {
    super()
    this.subject = content.kind === 'ready' ? 'Your quote is ready' : 'Your MakeXYZ quote'
  }

  prepare() {
    const { kind, lines, amount, amountIsTotal, link } = this.content
    const intro =
      kind === 'ready'
        ? 'Our team has reviewed your quote and it is ready to order.'
        : 'Here is the quote you saved on MakeXYZ.'
    const amountLabel = amountIsTotal ? 'Total' : 'Parts subtotal (before shipping and tax)'
    const pending = lines.some((line) => line.unitPrice === null)

    this.message.to(this.email)
    this.message.text(
      [
        intro,
        '',
        ...lines.map((line) =>
          line.unitPrice === null
            ? `${line.name} x ${line.quantity}: ${NEEDS_REVIEW}`
            : `${line.name} x ${line.quantity} at $${line.unitPrice} each: $${line.total}`
        ),
        '',
        ...(amount ? [`${amountLabel}: $${amount} USD`] : []),
        ...(pending ? ['Parts marked "Needs review" are priced by our team.'] : []),
        '',
        'View or order your quote (this link works for 30 days):',
        link,
      ].join('\n')
    )
    renderEmail(this.message, {
      heading: kind === 'ready' ? 'Your quote is ready' : 'Your MakeXYZ quote',
      preheader: amount ? `${intro} ${amountLabel}: $${amount} USD.` : intro,
      body: [
        paragraph(intro),
        table(
          [
            { label: 'Part' },
            { label: 'Qty', align: 'right' },
            { label: 'Each', align: 'right' },
            { label: 'Total', align: 'right' },
          ],
          lines.map((line) => [
            line.name,
            String(line.quantity),
            line.unitPrice === null ? NEEDS_REVIEW : `$${line.unitPrice}`,
            line.total === null ? '—' : `$${line.total}`,
          ]),
          amount ? { label: amountLabel, value: `$${amount} USD` } : undefined
        ),
        ...(pending
          ? [paragraph('Parts marked “Needs review” are priced by our team.', { muted: true })]
          : []),
        button(kind === 'ready' ? 'Review and order' : 'View or order your quote', link),
      ],
      footnote:
        'This link works for 30 days. Anyone with it can see and order this quote, so forward it only to people you trust.',
    })
  }
}

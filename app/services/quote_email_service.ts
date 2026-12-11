import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import Customer from '#models/customer'
import type Project from '#models/project'
import Quote from '#models/quote'
import User from '#models/user'
import QuoteEmailNotification, { type QuoteEmailLine } from '#mails/quote_email_notification'
import { issueGrant } from '#services/project_grant_service'
import { unpricedFiles } from '#services/quote_generation_service'
import env from '#start/env'

/**
 * Instant quotes by email: a copy the customer asked for ("email me this
 * quote") and the "your quote is ready" notice after staff price a reviewed
 * quote. Both link to the quote page with a fresh project grant, so the link
 * opens the quote on any device without an account.
 */

/**
 * `${INSTANT_QUOTE_URL}/<project uuid>?access=<grant>`. INSTANT_QUOTE_URL is
 * the website's quote page (e.g. https://makexyz.com/quote) - the API can't
 * know the website's address otherwise. Unset outside production, where the
 * bare path is used instead.
 */
export function quoteLinkFor(project: Project): string {
  const page = (env.get('INSTANT_QUOTE_URL') || '/quote').replace(/\/$/, '')
  return `${page}/${project.uuid}?access=${encodeURIComponent(issueGrant(project))}`
}

/** Where to email a project's customer: their own address, else their account's. */
export async function customerEmailFor(project: Project): Promise<string | null> {
  if (!project.customerId) return null
  const customer = await Customer.find(project.customerId)
  if (!customer) return null
  if (customer.email) return customer.email
  if (!customer.userId) return null
  const user = await User.find(customer.userId)
  return user?.email ?? null
}

/** The latest revision of the project's live quote lineage, if any. */
async function currentQuote(project: Project): Promise<Quote | null> {
  const quotes = await Quote.query()
    .where('projectId', project.id)
    .preload('items', (q) => q.preload('projectFile'))
  const latest = new Map<number, Quote>()
  for (const quote of quotes) {
    const root = quote.originQuoteId ?? quote.id
    const current = latest.get(root)
    if (!current || quote.revision > current.revision) latest.set(root, quote)
  }
  return [...latest.values()].find((quote) => quote.status !== 'rejected') ?? null
}

export async function sendQuoteEmail(
  project: Project,
  to: string,
  kind: 'copy' | 'ready'
): Promise<void> {
  const quote = await currentQuote(project)
  const unpriced = await unpricedFiles(project.id)
  const requested = quote?.reviewRequest?.quantities ?? {}

  const lines: QuoteEmailLine[] = [
    ...(quote?.items ?? []).map((item) => ({
      name: item.description ?? item.projectFile?.originalName ?? 'Part',
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      total: item.total,
    })),
    ...unpriced.map((file) => ({
      name: file.originalName,
      quantity: requested[file.uuid] ?? 1,
      unitPrice: null,
      total: null,
    })),
  ]

  const configured = Boolean(quote?.shippingMethod && quote.addressId)
  const amount = quote && unpriced.length === 0 ? (configured ? quote.total : quote.subtotal) : null

  await mail.send(
    new QuoteEmailNotification(to, {
      kind,
      lines,
      amount,
      amountIsTotal: configured,
      link: quoteLinkFor(project),
    })
  )
  logger.info({ projectUuid: project.uuid, kind }, 'Sent a quote email')
}

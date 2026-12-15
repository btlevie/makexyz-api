import type { HttpContext } from '@adonisjs/core/http'
import { activeCustomerOf } from '#services/identity_service'
import Order from '#models/order'
import Quote from '#models/quote'

/** Most recent quotes returned. A customer has far fewer; this only bounds the query. */
const LIMIT = 100

/** Statuses of a manual project's quotes its customer may see (as in QuotesController#index). */
const CUSTOMER_VISIBLE_MANUAL_STATUSES: Quote['status'][] = ['sent', 'accepted', 'rejected']

export default class AccountQuotesController {
  /**
   * The signed-in customer's open quotes, for their dashboard: the latest
   * revision of each quote lineage on their own projects. Quote-centric on
   * purpose - the customer never sees "projects"; projectUuid is only the key
   * the app links with.
   *
   * Left out: cancelled projects, rejected/superseded lineages, lineages that
   * already became an order (those are listed by AccountOrdersController), and
   * empty drafts (an upload with no part line yet and nothing submitted for
   * review), so abandoned uploads don't clutter the list. No customer record
   * means no quotes: an empty list, not a 404.
   */
  async index(ctx: HttpContext) {
    const user = ctx.auth.getUserOrFail()
    const customer = await activeCustomerOf(user.id)
    if (!customer) {
      return { data: [] }
    }

    const quotes = await Quote.query()
      .whereHas('project', (project) =>
        project.where('customerId', customer.id).whereNot('status', 'cancelled')
      )
      .preload('project', (project) => project.preload('projectFiles'))
      .preload('items', (items) => items.preload('projectFile'))

    const latestByLineage = new Map<number, Quote>()
    const lineageIds = new Map<number, number[]>()
    for (const quote of quotes) {
      // A manual project's drafts and held quotes are the vendor's working copies.
      if (
        quote.project.source === 'manual' &&
        !CUSTOMER_VISIBLE_MANUAL_STATUSES.includes(quote.status)
      ) {
        continue
      }
      const root = quote.lineageRootId
      lineageIds.set(root, [...(lineageIds.get(root) ?? []), quote.id])
      const current = latestByLineage.get(root)
      if (!current || quote.revision > current.revision) latestByLineage.set(root, quote)
    }

    const allIds = [...lineageIds.values()].flat()
    const orderedQuoteIds = new Set(
      allIds.length
        ? (await Order.query().whereIn('quoteId', allIds).select('quoteId')).map((o) => o.quoteId)
        : []
    )

    const rows = [...latestByLineage.entries()]
      .filter(([root, quote]) => {
        if (quote.status === 'rejected') return false
        if ((lineageIds.get(root) ?? []).some((id) => orderedQuoteIds.has(id))) return false
        const hasParts = quote.items.some((item) => item.lineKind === 'part')
        return hasParts || quote.reviewRequest !== null || quote.status !== 'draft'
      })
      .map(([, quote]) => quote)
      .sort((a, b) => timeOf(b) - timeOf(a))
      .slice(0, LIMIT)

    // Plain rows, not a transformer: wrapped by hand like ApiSerializer does.
    // After a split, one project has several quotes: name each by its part.
    const perProject = new Map<number, number>()
    for (const quote of rows) perProject.set(quote.projectId!, (perProject.get(quote.projectId!) ?? 0) + 1)
    return { data: rows.map((quote) => toRow(quote, (perProject.get(quote.projectId!) ?? 0) > 1)) }
  }
}

function timeOf(quote: Quote): number {
  return (quote.updatedAt ?? quote.createdAt)?.toMillis() ?? 0
}

function toRow(quote: Quote, split: boolean) {
  const parts = quote.items.filter((item) => item.lineKind === 'part')
  const submitted = (quote.reviewRequest?.quantities ?? {}) as Record<string, number>
  // The quote's own first part: a priced line, else a part submitted for review.
  const firstFile =
    parts.find((item) => item.projectFile)?.projectFile ??
    quote.project.projectFiles.find((file) => file.uuid in submitted) ??
    (split ? undefined : [...quote.project.projectFiles].sort((a, b) => a.id - b.id)[0])
  const title = quote.project.title
  const name =
    title && split && firstFile ? `${title}: ${firstFile.originalName}` : (title ?? firstFile?.originalName ?? null)
  return {
    uuid: quote.uuid,
    projectUuid: quote.project.uuid,
    source: quote.project.source,
    name,
    status: quote.status,
    reviewReason: quote.reviewReason,
    revision: quote.revision,
    // Parts not yet priced (submitted for review) have no part line.
    partCount: Math.max(parts.length, Object.keys(submitted).length),
    total: quote.total,
    createdAt: quote.createdAt,
    updatedAt: quote.updatedAt ?? quote.createdAt,
  }
}

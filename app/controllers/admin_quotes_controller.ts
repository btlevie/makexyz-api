import type { HttpContext } from '@adonisjs/core/http'
import Quote from '#models/quote'
import AdminQuoteReviewTransformer from '#transformers/admin_quote_review_transformer'
import QuoteTransformer from '#transformers/quote_transformer'
import { priceReviewedQuoteValidator, splitQuoteValidator } from '#validators/admin_quote'
import { isAdmin } from '#services/project_grant_service'
import { QuoteNotConfigurableError } from '#services/quote_generation_service'
import { splitQuote, InvalidSplitError } from '#services/quote_split_service'
import logger from '@adonisjs/core/services/logger'
import Project from '#models/project'
import { priceReviewedQuote, QuoteReviewError } from '#services/quote_review_service'
import { customerEmailFor, sendQuoteEmail } from '#services/quote_email_service'

export default class AdminQuotesController {
  /**
   * Quotes staff need to act on before a customer can proceed - each
   * lineage root currently flagged 'needs_review' (a reconfigured revision
   * inherits its root's already-resolved status, so only roots are listed),
   * plus any quote a customer submitted for pricing ('manual_pricing_required'
   * - always the latest revision of its lineage, priced with POST
   * admin/quotes/:uuid/price).
   * Not QuoteTransformer's shape - admin needs each item's technology and
   * ProjectFile uuid to decide how to split, which the customer-facing
   * transformer doesn't expose.
   */
  async needsReview(ctx: HttpContext) {
    const { response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }

    const quotes = await Quote.query()
      .where('status', 'needs_review')
      .where((q) => q.whereNull('originQuoteId').orWhere('reviewReason', 'manual_pricing_required'))
      .preload('items', (q) => q.preload('projectFile'))
      .orderBy('createdAt', 'asc')

    return await serialize(AdminQuoteReviewTransformer.transform(quotes))
  }

  /**
   * Prices the parts a customer submitted for review, by hand - see
   * quote_review_service.ts#priceReviewedQuote - then emails the customer
   * that their quote is ready. The email is best-effort: the price stands
   * even if sending fails.
   */
  async price(ctx: HttpContext) {
    const { params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }
    const { lines } = await request.validateUsing(priceReviewedQuoteValidator)

    const quote = await Quote.findBy('uuid', params.uuid)
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    let priced: Quote
    try {
      priced = await priceReviewedQuote(quote, lines, ctx.auth.getUserOrFail().id)
    } catch (error) {
      if (error instanceof QuoteReviewError) {
        return error.status === 409
          ? response.conflict({ error: error.message })
          : response.unprocessableEntity({ error: error.message })
      }
      throw error
    }

    const project = await Project.findOrFail(priced.projectId)
    const to = await customerEmailFor(project)
    if (to) {
      try {
        await sendQuoteEmail(project, to, 'ready')
      } catch (error) {
        logger.error(
          { quoteUuid: priced.uuid, error: String(error) },
          'Failed to send a quote-ready email'
        )
      }
    } else {
      logger.warn({ quoteUuid: priced.uuid }, 'Priced a quote with no customer email to notify')
    }

    await priced.load('items', (q) => q.preload('projectFile'))
    await priced.load('address')
    return await serialize(QuoteTransformer.transform(priced))
  }

  /**
   * Splits a 'needs_review' quote by dividing its items into groups (by
   * ProjectFile uuid) - see quote_split_service.ts.
   */
  async split(ctx: HttpContext) {
    const { params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) {
      return response.forbidden({ error: 'Admin access required' })
    }

    const { groups } = await request.validateUsing(splitQuoteValidator)

    const quote = await Quote.findBy('uuid', params.uuid)
    if (!quote) {
      return response.notFound({ error: 'Quote not found' })
    }

    try {
      const resulting = await splitQuote(
        quote,
        groups.map((group) => group.projectFileUuids),
        ctx.auth.getUserOrFail().id
      )
      return await serialize(QuoteTransformer.transform(resulting))
    } catch (error) {
      if (error instanceof InvalidSplitError) {
        return response.unprocessableEntity({ error: error.message })
      }
      if (error instanceof QuoteNotConfigurableError) {
        return response.conflict({ error: error.message })
      }
      throw error
    }
  }
}

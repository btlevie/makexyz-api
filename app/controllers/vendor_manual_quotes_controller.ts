import type { HttpContext } from '@adonisjs/core/http'
import type Vendor from '#models/vendor'
import { resolveVendor } from '#services/vendor_onboarding_service'
import { findVendorProject, ManualProjectError } from '#services/manual_project_service'
import {
  createDraft,
  deleteDraft,
  findProjectQuote,
  listProjectQuotes,
  ManualQuoteError,
  QuoteBlockedError,
  sendQuote,
  updateDraft,
} from '#services/manual_quote_service'
import ManualQuoteTransformer from '#transformers/manual_quote_transformer'
import {
  createManualQuoteValidator,
  sendManualQuoteValidator,
  updateManualQuoteValidator,
} from '#validators/manual_quote'

/**
 * A vendor writing, sending and revising quotes on their own manual projects
 * (docs/plans/manual_quotes.md, section 4). Everything is scoped to this
 * vendor's project - anything else is a 404.
 */
export default class VendorManualQuotesController {
  async index(ctx: HttpContext) {
    return this.withProject(ctx, async (_vendor, project) =>
      ctx.serialize(ManualQuoteTransformer.transform(await listProjectQuotes(project)))
    )
  }

  async show(ctx: HttpContext) {
    return this.withProject(ctx, async (_vendor, project) =>
      ctx.serialize(
        ManualQuoteTransformer.transform(await findProjectQuote(project, ctx.params.uuid))
      )
    )
  }

  async store(ctx: HttpContext) {
    const input = await ctx.request.validateUsing(createManualQuoteValidator)
    return this.withProject(ctx, async (vendor, project) => {
      const quote = await createDraft(vendor, project, input, ctx.auth.getUserOrFail().id)
      ctx.response.status(201)
      return ctx.serialize(ManualQuoteTransformer.transform(quote))
    })
  }

  async update(ctx: HttpContext) {
    const input = await ctx.request.validateUsing(updateManualQuoteValidator)
    return this.withProject(ctx, async (vendor, project) => {
      const quote = await findProjectQuote(project, ctx.params.uuid)
      return ctx.serialize(
        ManualQuoteTransformer.transform(await updateDraft(vendor, project, quote, input))
      )
    })
  }

  async destroy(ctx: HttpContext) {
    return this.withProject(ctx, async (vendor, project) => {
      await deleteDraft(vendor, project, await findProjectQuote(project, ctx.params.uuid))
      return ctx.response.noContent()
    })
  }

  /** Sends a draft. 422 with the reason when moderation blocks its text. */
  async send(ctx: HttpContext) {
    const options = await ctx.request.validateUsing(sendManualQuoteValidator)
    return this.withProject(ctx, async (vendor, project) => {
      const quote = await findProjectQuote(project, ctx.params.uuid)
      const sent = await sendQuote(vendor, project, quote, options, ctx.auth.getUserOrFail().id)
      return ctx.serialize(ManualQuoteTransformer.transform(sent))
    })
  }

  private async withProject(
    ctx: HttpContext,
    action: (vendor: Vendor, project: Awaited<ReturnType<typeof findVendorProject>>) => unknown
  ) {
    const vendor = await resolveVendor(ctx)
    if (!vendor) {
      return ctx.response.forbidden({ error: 'No vendor record for this account' })
    }
    try {
      const project = await findVendorProject(vendor, ctx.params.projectUuid)
      return await action(vendor, project)
    } catch (error) {
      if (error instanceof QuoteBlockedError) {
        return ctx.response.unprocessableEntity({ error: error.reason, code: 'moderation_blocked' })
      }
      if (error instanceof ManualQuoteError || error instanceof ManualProjectError) {
        return ctx.response.status(error.status).send({ error: error.message })
      }
      throw error
    }
  }
}

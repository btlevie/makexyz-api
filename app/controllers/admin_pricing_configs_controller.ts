import type { HttpContext } from '@adonisjs/core/http'
import PricingConfig from '#models/pricing_config'
import AdminPricingConfigTransformer from '#transformers/admin_pricing_config_transformer'
import {
  createPricingDraftValidator,
  previewPricingValidator,
  updatePricingDraftValidator,
} from '#validators/admin_config'
import { TECHNOLOGIES } from '#validators/vendor_onboarding'
import { isAdmin } from '#services/project_grant_service'
import {
  activatePricingVersion,
  ConfigAdminError,
  configErrorResponse,
  createPricingDraft,
  findPricingConfig,
  previewPricing,
  updatePricingDraft,
  versionParam,
} from '#services/config_admin_service'

/**
 * Instant-quote pricing versions (config_admin_service.ts): list them, draft
 * a new one, edit it until it goes live, preview it against a real quote,
 * activate it. Same manual isAdmin() check as the other admin controllers.
 */
export default class AdminPricingConfigsController {
  /** GET /v1/admin/pricing-configs?technology= - newest version first. */
  async index(ctx: HttpContext) {
    const { request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const technology = request.input('technology')
    if (technology !== undefined && !(TECHNOLOGIES as readonly string[]).includes(technology)) {
      return response.unprocessableEntity({
        error: `technology must be one of ${TECHNOLOGIES.join(', ')}`,
      })
    }
    const configs = await PricingConfig.query()
      .if(technology, (q) => q.where('technology', technology))
      .preload('fdmValues')
      .preload('createdBy')
      .orderBy('technology', 'asc')
      .orderBy('version', 'desc')
    return await serialize(AdminPricingConfigTransformer.transform(configs))
  }

  async show(ctx: HttpContext) {
    if (!isAdmin(ctx)) return ctx.response.forbidden({ error: 'Admin access required' })
    try {
      const config = await this.find(ctx)
      return await ctx.serialize(AdminPricingConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, ctx.response)
    }
  }

  /** POST /v1/admin/pricing-configs/:technology - a new draft version (not active). */
  async store(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    if (!(TECHNOLOGIES as readonly string[]).includes(params.technology)) {
      return response.notFound({ error: 'Unknown technology' })
    }
    const input = await request.validateUsing(createPricingDraftValidator)
    try {
      const config = await createPricingDraft(params.technology, input, auth.getUserOrFail().id)
      response.status(201)
      return await serialize(AdminPricingConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  async update(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(updatePricingDraftValidator)
    try {
      const config = await updatePricingDraft(await this.find(ctx), input, auth.getUserOrFail().id)
      return await serialize(AdminPricingConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  /** POST .../preview - prices a quote or a described part under this version and the active one. */
  async preview(ctx: HttpContext) {
    const { request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(previewPricingValidator)
    try {
      return await serialize(await previewPricing(await this.find(ctx), input))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  async activate(ctx: HttpContext) {
    const { auth, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    try {
      const config = await activatePricingVersion(await this.find(ctx), auth.getUserOrFail().id)
      return await serialize(AdminPricingConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  private async find(ctx: HttpContext) {
    const version = versionParam(ctx.params.version)
    if (version === null) throw new ConfigAdminError('Pricing version not found', 404)
    return findPricingConfig(ctx.params.technology, version)
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import ProductionTimeConfig from '#models/production_time_config'
import AdminProductionTimeConfigTransformer from '#transformers/admin_production_time_config_transformer'
import {
  createProductionTimeDraftValidator,
  updateProductionTimeDraftValidator,
} from '#validators/admin_config'
import { isAdmin } from '#services/project_grant_service'
import {
  activateProductionTimeVersion,
  ConfigAdminError,
  createProductionTimeDraft,
  findProductionTimeConfig,
  updateProductionTimeDraft,
} from '#services/config_admin_service'
import { configErrorResponse, versionParam } from '#services/config_admin_service'

/** Production-time (rush fee) versions: list, draft, edit until live, activate. */
export default class AdminProductionTimeConfigsController {
  async index(ctx: HttpContext) {
    if (!isAdmin(ctx)) return ctx.response.forbidden({ error: 'Admin access required' })
    const configs = await ProductionTimeConfig.query()
      .preload('tiers')
      .preload('createdBy')
      .orderBy('version', 'desc')
    return await ctx.serialize(AdminProductionTimeConfigTransformer.transform(configs))
  }

  async store(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(createProductionTimeDraftValidator)
    try {
      const config = await createProductionTimeDraft(input, auth.getUserOrFail().id)
      response.status(201)
      return await serialize(AdminProductionTimeConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  async update(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(updateProductionTimeDraftValidator)
    try {
      const config = await updateProductionTimeDraft(
        await this.find(ctx),
        input,
        auth.getUserOrFail().id
      )
      return await serialize(AdminProductionTimeConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  async activate(ctx: HttpContext) {
    const { auth, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    try {
      const config = await activateProductionTimeVersion(
        await this.find(ctx),
        auth.getUserOrFail().id
      )
      return await serialize(AdminProductionTimeConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  private async find(ctx: HttpContext) {
    const version = versionParam(ctx.params.version)
    if (version === null) throw new ConfigAdminError('Production-time version not found', 404)
    return findProductionTimeConfig(version)
  }
}

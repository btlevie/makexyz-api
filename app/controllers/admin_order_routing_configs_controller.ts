import type { HttpContext } from '@adonisjs/core/http'
import OrderRoutingConfig from '#models/order_routing_config'
import AdminOrderRoutingConfigTransformer from '#transformers/admin_order_routing_config_transformer'
import { createRoutingDraftValidator, updateRoutingDraftValidator } from '#validators/admin_config'
import { isAdmin } from '#services/project_grant_service'
import {
  activateRoutingVersion,
  ConfigAdminError,
  createRoutingDraft,
  findRoutingConfig,
  updateRoutingDraft,
} from '#services/config_admin_service'
import { configErrorResponse, versionParam } from '#services/config_admin_service'

/** Order-routing versions (the preferred-vendor window): list, draft, edit until live, activate. */
export default class AdminOrderRoutingConfigsController {
  async index(ctx: HttpContext) {
    if (!isAdmin(ctx)) return ctx.response.forbidden({ error: 'Admin access required' })
    const configs = await OrderRoutingConfig.query().preload('createdBy').orderBy('version', 'desc')
    return await ctx.serialize(AdminOrderRoutingConfigTransformer.transform(configs))
  }

  async store(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(createRoutingDraftValidator)
    try {
      const config = await createRoutingDraft(input, auth.getUserOrFail().id)
      response.status(201)
      return await serialize(AdminOrderRoutingConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  async update(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(updateRoutingDraftValidator)
    try {
      const config = await updateRoutingDraft(await this.find(ctx), input, auth.getUserOrFail().id)
      return await serialize(AdminOrderRoutingConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  async activate(ctx: HttpContext) {
    const { auth, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    try {
      const config = await activateRoutingVersion(await this.find(ctx), auth.getUserOrFail().id)
      return await serialize(AdminOrderRoutingConfigTransformer.transform(config))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  private async find(ctx: HttpContext) {
    const version = versionParam(ctx.params.version)
    if (version === null) throw new ConfigAdminError('Routing version not found', 404)
    return findRoutingConfig(version)
  }
}

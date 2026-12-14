import type { HttpContext } from '@adonisjs/core/http'
import Material from '#models/material'
import MaterialColor from '#models/material_color'
import AdminMaterialTransformer from '#transformers/admin_material_transformer'
import {
  createColorValidator,
  createMaterialValidator,
  updateColorValidator,
  updateMaterialValidator,
} from '#validators/admin_config'
import { isAdmin } from '#services/project_grant_service'
import {
  createColor,
  createMaterial,
  listMaterials,
  updateColor,
  updateMaterial,
} from '#services/config_admin_service'
import { configErrorResponse } from '#services/config_admin_service'

/**
 * Materials and their colors, with the internal pricing inputs (true cost
 * per gram, density). Edited in place - a true-cost change reaches the next
 * instant quote, since the bulk floor reads it live. No deletes: quotes and
 * vendor payout rates point at these rows.
 */
export default class AdminMaterialsController {
  async index(ctx: HttpContext) {
    if (!isAdmin(ctx)) return ctx.response.forbidden({ error: 'Admin access required' })
    return await ctx.serialize(AdminMaterialTransformer.transform(await listMaterials()))
  }

  async store(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(createMaterialValidator)
    const material = await createMaterial(input, auth.getUserOrFail().id)
    response.status(201)
    return await serialize(AdminMaterialTransformer.transform(material))
  }

  async update(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(updateMaterialValidator)
    const material = await Material.findBy('uuid', params.uuid)
    if (!material) return response.notFound({ error: 'Material not found' })
    const updated = await updateMaterial(material, input, auth.getUserOrFail().id)
    return await serialize(AdminMaterialTransformer.transform(updated))
  }

  /** POST /v1/admin/materials/:uuid/colors - answers with the whole material. */
  async storeColor(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(createColorValidator)
    const material = await Material.findBy('uuid', params.uuid)
    if (!material) return response.notFound({ error: 'Material not found' })
    try {
      await createColor(material, input, auth.getUserOrFail().id)
    } catch (error) {
      return configErrorResponse(error, response)
    }
    await material.load('colors', (q) => q.orderBy('isDefault', 'desc').orderBy('name', 'asc'))
    response.status(201)
    return await serialize(AdminMaterialTransformer.transform(material))
  }

  /** PATCH /v1/admin/material-colors/:uuid - answers with the whole material. */
  async updateColor(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(updateColorValidator)
    const color = await MaterialColor.findBy('uuid', params.uuid)
    if (!color) return response.notFound({ error: 'Color not found' })
    try {
      await updateColor(color, input, auth.getUserOrFail().id)
    } catch (error) {
      return configErrorResponse(error, response)
    }
    const material = await Material.findOrFail(color.materialId)
    await material.load('colors', (q) => q.orderBy('isDefault', 'desc').orderBy('name', 'asc'))
    return await serialize(AdminMaterialTransformer.transform(material))
  }
}

import type { HttpContext } from '@adonisjs/core/http'
import ServiceableCountry from '#models/serviceable_country'
import AdminServiceableCountryTransformer from '#transformers/admin_serviceable_country_transformer'
import {
  createServiceableCountryValidator,
  updateServiceableCountryValidator,
} from '#validators/admin_config'
import { isAdmin } from '#services/project_grant_service'
import { createServiceableCountry, setServiceableCountry } from '#services/config_admin_service'
import { configErrorResponse } from '#services/config_admin_service'

/** Countries we ship to: every row, on or off. Turned-off countries stay listed so they can be turned back on. */
export default class AdminServiceableCountriesController {
  async index(ctx: HttpContext) {
    if (!isAdmin(ctx)) return ctx.response.forbidden({ error: 'Admin access required' })
    const countries = await ServiceableCountry.query().orderBy('countryName', 'asc')
    return await ctx.serialize(AdminServiceableCountryTransformer.transform(countries))
  }

  async store(ctx: HttpContext) {
    const { auth, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const input = await request.validateUsing(createServiceableCountryValidator)
    try {
      const country = await createServiceableCountry(input, auth.getUserOrFail().id)
      response.status(201)
      return await serialize(AdminServiceableCountryTransformer.transform(country))
    } catch (error) {
      return configErrorResponse(error, response)
    }
  }

  async update(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!isAdmin(ctx)) return response.forbidden({ error: 'Admin access required' })
    const { isActive } = await request.validateUsing(updateServiceableCountryValidator)
    const country = await ServiceableCountry.find(String(params.code).toUpperCase())
    if (!country) return response.notFound({ error: 'Country not found' })
    const updated = await setServiceableCountry(country, isActive, auth.getUserOrFail().id)
    return await serialize(AdminServiceableCountryTransformer.transform(updated))
  }
}

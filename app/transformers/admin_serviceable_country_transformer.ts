import { BaseTransformer } from '@adonisjs/core/transformers'
import type ServiceableCountry from '#models/serviceable_country'

export default class AdminServiceableCountryTransformer extends BaseTransformer<ServiceableCountry> {
  toObject() {
    return {
      countryCode: this.resource.countryCode,
      countryName: this.resource.countryName,
      isActive: this.resource.isActive,
      updatedAt: this.resource.updatedAt,
    }
  }
}

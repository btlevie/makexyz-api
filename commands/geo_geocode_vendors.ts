import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import Vendor from '#models/vendor'
import { geocodeVendor } from '#services/geocoding_service'

/**
 * (Re-)geocodes vendors from their own default business addresses - after
 * migrating vendors from the legacy app (whose stored coordinates are long
 * past Google's 30-day limit and are never copied) or after setting
 * GOOGLE_GEOCODING_API_KEY. By default only vendors not yet located; --all
 * re-checks every vendor (an unchanged city costs no Google call).
 *
 *   node ace geo:geocode-vendors
 *   node ace geo:geocode-vendors --all
 */
export default class GeoGeocodeVendors extends BaseCommand {
  static commandName = 'geo:geocode-vendors'
  static description = 'Geocode vendors from their default business address'
  static options: CommandOptions = { startApp: true }

  @flags.boolean({ description: 'Every vendor, not only those not yet located', default: false })
  declare all: boolean

  async run() {
    const vendors = await Vendor.query()
      .if(!this.all, (query) => query.whereNot('geocodeStatus', 'ok'))
      .orderBy('id', 'asc')
    const counts: Record<string, number> = {}
    let failed = 0
    for (const vendor of vendors) {
      try {
        await geocodeVendor(vendor)
        counts[vendor.geocodeStatus] = (counts[vendor.geocodeStatus] ?? 0) + 1
      } catch (error) {
        failed++
        this.logger.warning(`${vendor.uuid}: ${(error as Error).message}`)
      }
    }
    this.logger.info(
      `Geocoded ${vendors.length} vendors: ${
        Object.entries(counts)
          .map(([status, count]) => `${count} ${status}`)
          .join(', ') || 'none'
      }${failed ? `, ${failed} failed` : ''}`
    )
  }
}

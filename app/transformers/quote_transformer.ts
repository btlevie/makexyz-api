import { BaseTransformer } from '@adonisjs/core/transformers'
import type Quote from '#models/quote'
import Vendor from '#models/vendor'
import AddressTransformer from '#transformers/address_transformer'

/**
 * A quote as the customer sees it. Manual quotes (written by a vendor - see
 * manual_quote_service.ts) also carry the vendor's public name and profile,
 * when it was sent and until when it's valid, and where the vendor priced
 * shipping to. Never the commission or the vendor's payout.
 */
export default class QuoteTransformer extends BaseTransformer<Quote> {
  async toObject() {
    const vendor = this.resource.vendorId ? await Vendor.find(this.resource.vendorId) : null
    return {
      uuid: this.resource.uuid,
      status: this.resource.status,
      // Only meaningful when status is 'needs_review' - lets the frontend
      // tailor its "further review needed" message per reason without a
      // backend change next time a second trigger reason exists.
      reviewReason: this.resource.reviewReason,
      // What the customer submitted for review (manual_pricing_required):
      // { submittedAt, quantities: { [projectFileUuid]: n }, note }.
      reviewRequest: this.resource.reviewRequest,
      revision: this.resource.revision,
      generatedBy: this.resource.generatedBy,
      subtotal: this.resource.subtotal,
      tax: this.resource.tax,
      total: this.resource.total,
      destinationCountry: this.resource.destinationCountry,
      shippingMethod: this.resource.shippingMethod,
      shippingFeeAmount: this.resource.shippingFeeAmount,
      productionTimeBusinessDays: this.resource.productionTimeBusinessDays,
      productionTimeFeeAmount: this.resource.productionTimeFeeAmount,
      manual: vendor
        ? {
            vendor: { displayName: vendor.displayName, profileSlug: vendor.profileSlug },
            notes: this.resource.notes,
            sentAt: this.resource.sentAt,
            expiresAt: this.resource.expiresAt,
            quotedDestination: {
              country: this.resource.quotedDestinationCountry,
              postalCode: this.resource.quotedDestinationPostalCode,
            },
            rejectionReason: this.resource.rejectionReason,
          }
        : null,
      shippingAddress: this.resource.address
        ? await AddressTransformer.transform(this.resource.address)
        : null,
      items: this.resource.items.map((item) => ({
        // What PATCH .../quantities addresses a line by. Needs items'
        // projectFile preloaded; null only for a line with no file.
        projectFileUuid: item.projectFile?.uuid ?? null,
        itemType: item.itemType,
        // 'part' | 'service' | 'shipping' - always 'part' on instant quotes.
        lineKind: item.lineKind,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total,
        // Full calculation breakdown, for support and auditing.
        // A hand-priced line (staff) shows only that it was priced by hand -
        // not who priced it.
        pricing: item.pricingSnapshot?.manual === true ? { manual: true } : item.pricingSnapshot,
      })),
    }
  }
}

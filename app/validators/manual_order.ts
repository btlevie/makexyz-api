import vine from '@vinejs/vine'

/** A decimal measurement or amount as a string (never a float). */
const decimal = () =>
  vine
    .string()
    .trim()
    .regex(/^\d{1,8}(\.\d{1,2})?$/)

/** POST /v1/vendor/orders/:uuid/tracking - a manual order shipped with the vendor's own carrier. */
export const vendorTrackingValidator = vine.create({
  // EasyPost carrier names: USPS, UPS, FedEx, DHLExpress, CanadaPost...
  carrier: vine.string().trim().minLength(2).maxLength(40),
  trackingNumber: vine
    .string()
    .trim()
    .regex(/^[A-Za-z0-9 -]{4,64}$/),
  weightOz: decimal().optional(),
  lengthIn: decimal().optional(),
  widthIn: decimal().optional(),
  heightIn: decimal().optional(),
})

/** POST /v1/vendor/orders/:uuid/cancel */
export const vendorCancelOrderValidator = vine.create({
  reason: vine.string().trim().minLength(3).maxLength(500),
})

/** POST /v1/admin/orders/:uuid/refund - full when amount is omitted. */
export const adminRefundOrderValidator = vine.create({
  amount: decimal().optional(),
  reason: vine.string().trim().minLength(3).maxLength(500),
})

/** POST /v1/admin/orders/:uuid/mark-delivered */
export const adminMarkDeliveredValidator = vine.create({
  note: vine.string().trim().maxLength(1000).optional(),
})

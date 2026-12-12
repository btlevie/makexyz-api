import string from '@adonisjs/core/helpers/string'
import { DateTime } from 'luxon'
import CheckoutSession from '#models/checkout_session'
import Customer from '#models/customer'
import Order from '#models/order'
import OrderRoutingConfig from '#models/order_routing_config'
import Payment from '#models/payment'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import Vendor from '#models/vendor'
import { fakePaymentGateway } from '#services/payment_gateway_service'
import { readyVendorForOrder } from '#tests/helpers/payouts'
import { activeVendorAttributes, signupAs, withRole } from '#tests/helpers/vendors'

/**
 * One user who is both a customer and an active vendor (identity comes from
 * records - identity_service.ts). The signup session starts in the customer
 * role; `vendorSession` is the same session switched to the vendor role.
 */
export async function dualUser(client: any) {
  const { session, user } = await signupAs(client, 'customer')
  user.emailVerifiedAt = DateTime.now()
  await user.save()
  const customer = await Customer.findByOrFail('userId', user.id)
  const vendor = await Vendor.create({
    uuid: string.uuid(),
    userId: user.id,
    displayName: 'Self Print',
    ...activeVendorAttributes(),
  })
  return {
    user,
    customer,
    vendor,
    customerSession: withRole(session, 'customer'),
    vendorSession: withRole(session, 'vendor'),
  }
}

export async function seedOrderRoutingConfig() {
  return OrderRoutingConfig.create({
    name: 'Test order routing',
    version: 1,
    isActive: true,
    preferredWindowHours: 24,
  })
}

/**
 * An instant-quote order for `customer`, open to any capable vendor, with its
 * payment authorized on the fake gateway (so acceptance would capture it).
 */
export async function openInstantOrder(customer: Customer) {
  const project = await Project.create({
    uuid: string.uuid(),
    customerId: customer.id,
    status: 'draft',
  })
  const quote = await Quote.create({
    uuid: string.uuid(),
    projectId: project.id,
    revision: 1,
    subtotal: '100.00',
    tax: '8.00',
    total: '108.00',
    status: 'accepted',
    generatedBy: 'system',
    destinationCountry: 'US',
    shippingMethod: 'free',
    shippingFeeAmount: '0.00',
    productionTimeBusinessDays: 5,
    productionTimeFeeAmount: '0.00',
  })
  const checkoutSession = await CheckoutSession.create({
    uuid: string.uuid(),
    quoteId: quote.id,
    projectId: project.id,
    customerId: customer.id,
    status: 'active',
    expiresAt: DateTime.now().plus({ hours: 120 }),
  })
  const order = await Order.create({
    uuid: string.uuid(),
    quoteId: quote.id,
    customerId: customer.id,
    projectId: project.id,
    orderNumber: `ORD-${string.generateRandom(6).toUpperCase()}`,
    subtotal: quote.subtotal,
    tax: quote.tax,
    total: quote.total,
    status: 'open',
    routingStage: 'open',
    shippingMethod: 'free',
    shippingFeeAmount: '0.00',
    productionTimeBusinessDays: 5,
    productionTimeFeeAmount: '0.00',
  })
  const projectFile = await ProjectFile.create({
    uuid: string.uuid(),
    projectId: project.id,
    fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
    originalName: 'part.stl',
    mimeType: 'model/stl',
    fileSize: 1024,
    status: 'completed',
    technology: 'fdm',
  })
  await order.related('items').create({
    projectFileId: projectFile.id,
    itemType: 'printing',
    description: 'part',
    quantity: 1,
    unitPrice: '100.00',
    total: '100.00',
  })

  const { transactionId } = await fakePaymentGateway.authorize({
    expectedAmount: '108.00',
    quoteUuid: quote.uuid,
    metadata: {},
  })
  const payment = await Payment.create({
    checkoutSessionId: checkoutSession.id,
    provider: 'stripe',
    transactionId,
    amount: '108.00',
    status: 'authorized',
    authorizedAt: DateTime.now(),
    providerFee: '0.00',
    netAmount: '108.00',
  })
  return { project, quote, checkoutSession, order, payment, projectFile }
}

/** Everything a vendor needs to accept `order` (fdm): capability, payout method and rates. */
export async function readyToAccept(vendor: Vendor, order: Order) {
  await vendor
    .related('technologyCapabilities')
    .updateOrCreate(
      { technology: 'fdm' },
      { technology: 'fdm', isPreferred: false, status: 'approved' }
    )
  await readyVendorForOrder(order, vendor)
}

import Conversation from '#models/conversation'
import type Project from '#models/project'
import { createManualProject } from '#services/manual_project_service'
import { activeVendor, startInquiry, verifiedCustomer } from '#tests/helpers/messaging'
import { makePayoutReady } from '#tests/helpers/payouts'

export function dataOf(response: any) {
  return response.body().data
}

/** Two parts at 12.50, a 40.00 service and 15.00 shipping: 65.00 + 15.00 = 80.00 before tax. */
export const QUOTE_LINES = [
  { lineKind: 'part', description: 'Bracket, PETG, black', quantity: 2, unitPrice: '12.50' },
  {
    lineKind: 'service',
    description: 'Design tweak: add mounting holes',
    quantity: 1,
    unitPrice: '40.00',
  },
  { lineKind: 'shipping', description: 'USPS Ground Advantage', quantity: 1, unitPrice: '15.00' },
]

/** A payout-ready vendor, a customer, an inquiry between them and a manual project on it. */
export async function manualProject(client: any) {
  const customer = await verifiedCustomer(client)
  const vendor = await activeVendor(client)
  await makePayoutReady(vendor.vendor)
  const started = await startInquiry(client, customer.session, vendor.vendor)
  started.assertStatus(201)
  const conversation = await Conversation.findByOrFail('uuid', dataOf(started).conversation.uuid)
  const project = await createManualProject(vendor.vendor, conversation, {}, vendor.user.id)
  return { customer, vendor, conversation, project }
}

/** Drafts and sends a quote (priced to US 94110 unless overridden); returns the vendor's view of it. */
export async function sentQuote(
  client: any,
  session: any,
  project: Project,
  body: Record<string, unknown> = {}
) {
  const drafted = await client
    .post(`/v1/vendor/projects/${project.uuid}/quotes`)
    .withSession(session)
    .json({
      lines: QUOTE_LINES,
      quotedDestinationCountry: 'US',
      quotedDestinationPostalCode: '94110',
      ...body,
    })
  drafted.assertStatus(201)
  const sent = await client
    .post(`/v1/vendor/projects/${project.uuid}/quotes/${dataOf(drafted).uuid}/send`)
    .withSession(session)
    .json({})
  sent.assertStatus(200)
  return dataOf(sent)
}

/** A custom quote sent, configured (US 94110) and paid: an `accepted` manual order. */
export async function paidManualOrder(client: any) {
  const parties = await manualProject(client)
  const sent = await sentQuote(client, parties.vendor.session, parties.project)
  const configured = await client
    .patch(`/v1/projects/${parties.project.uuid}/quotes/${sent.uuid}/configure`)
    .withSession(parties.customer.session)
    .json({
      shippingRecipientName: 'Sam Customer',
      shippingLine1: '500 Valencia St',
      shippingCity: 'San Francisco',
      shippingState: 'CA',
      shippingPostalCode: '94110',
    })
  configured.assertStatus(200)
  const paid = await client
    .post(`/v1/projects/${parties.project.uuid}/quotes/${sent.uuid}/pay`)
    .withSession(parties.customer.session)
    .json({ provider: 'stripe', providerToken: 'pm_card_visa' })
  paid.assertStatus(200)
  return { ...parties, quoteUuid: sent.uuid as string, orderUuid: dataOf(paid).uuid as string }
}

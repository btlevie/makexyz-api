import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import Address from '#models/address'
import CheckoutSession from '#models/checkout_session'
import Customer from '#models/customer'
import Order from '#models/order'
import Payment from '#models/payment'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import { issueGrant } from '#services/project_grant_service'
import { fakePaymentGateway } from '#services/payment_gateway_service'
import { expireCheckoutSession } from '#services/checkout_service'

async function createAcceptedQuote(options: { withCustomer?: boolean } = {}) {
  const customer =
    options.withCustomer === false ? null : await Customer.create({ uuid: string.uuid() })
  const project = await Project.create({
    uuid: string.uuid(),
    customerId: customer?.id ?? null,
    status: 'draft',
  })
  const projectFile = await ProjectFile.create({
    uuid: string.uuid(),
    projectId: project.id,
    fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
    originalName: 'cube.stl',
    mimeType: 'model/stl',
    fileSize: 1024,
    status: 'completed',
  })
  // Built directly (bypassing the real configure HTTP call) - see
  // quote_configuration.spec.ts for the endpoint's own coverage of address
  // creation/selection.
  const address = await Address.create({
    uuid: string.uuid(),
    ownerType: 'customer',
    customerId: customer?.id ?? null,
    recipientName: 'Jane Doe',
    line1: '123 Main St',
    city: 'Springfield',
    postalCode: '62704',
    country: 'US',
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
    addressId: address.id,
  })
  await quote.related('items').create({
    projectFileId: projectFile.id,
    itemType: 'printing',
    description: projectFile.originalName,
    quantity: 1,
    unitPrice: '100.00',
    total: '100.00',
  })

  return { project, projectFile, quote, address, grant: issueGrant(project) }
}

function reopen(client: any, project: Project, quote: Quote, grant: string) {
  return client
    .patch(`/v1/projects/${project.uuid}/quotes/${quote.uuid}/reopen`)
    .header('x-project-grant', grant)
}

function pay(client: any, project: Project, quote: Quote, grant: string) {
  return client
    .post(`/v1/projects/${project.uuid}/quotes/${quote.uuid}/pay`)
    .header('x-project-grant', grant)
    .json({ provider: 'stripe' })
}

test.group('Quotes | reopen an accepted quote', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    await limiter.clear()
    fakePaymentGateway.reset()
    return async () => {
      drive.restore()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('writes a draft revision carrying the lines and shipping', async ({ client, assert }) => {
    const { project, quote, grant, address } = await createAcceptedQuote()

    const response = await reopen(client, project, quote, grant)

    response.assertStatus(200)
    const body = response.body().data as Record<string, any>
    const reopened = await Quote.findByOrFail('uuid', body.uuid)
    assert.equal(body.status, 'draft')
    assert.equal(body.revision, 2)
    assert.equal(body.total, '108.00')
    assert.equal(body.shippingMethod, 'free')
    assert.equal(body.productionTimeBusinessDays, 5)
    assert.lengthOf(body.items, 1)

    assert.equal(reopened.addressId, address.id)
    assert.equal(reopened.originQuoteId, quote.id)
    // The accepted revision is retired, pointing at its replacement.
    await quote.refresh()
    assert.equal(quote.status, 'rejected')
    assert.equal(quote.rejectionReason, 'superseded')
    assert.equal(quote.supersededByQuoteId, reopened.id)
  })

  test('after reopening, the last part can be removed (the project is cancelled)', async ({
    client,
    assert,
  }) => {
    const { project, projectFile, quote, grant } = await createAcceptedQuote()
    const reopened = await reopen(client, project, quote, grant)
    reopened.assertStatus(200)

    const response = await client
      .delete(`/v1/projects/files/${projectFile.uuid}`)
      .header('x-project-grant', grant)

    response.assertStatus(200)
    response.assertBodyContains({ data: { projectCancelled: true } })
    assert.isNull(await ProjectFile.find(projectFile.id))
  })

  test('without reopening, removing a part is refused', async ({ client }) => {
    const { projectFile, grant } = await createAcceptedQuote()

    const response = await client
      .delete(`/v1/projects/files/${projectFile.uuid}`)
      .header('x-project-grant', grant)

    response.assertStatus(409)
  })

  test('the reopened draft can be configured again and re-accepted', async ({ client }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    const reopened = await reopen(client, project, quote, grant)
    const draftUuid = (reopened.body().data as { uuid: string }).uuid

    const accepted = await client
      .patch(`/v1/projects/${project.uuid}/quotes/${draftUuid}/accept`)
      .header('x-project-grant', grant)

    accepted.assertStatus(200)
    accepted.assertBodyContains({ data: { status: 'accepted', revision: 2 } })
  })

  test('is harmless to repeat on a draft', async ({ client, assert }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    const first = await reopen(client, project, quote, grant)
    const draft = await Quote.findByOrFail('uuid', (first.body().data as { uuid: string }).uuid)

    const again = await reopen(client, project, draft, grant)

    again.assertStatus(200)
    again.assertBodyContains({ data: { uuid: draft.uuid, status: 'draft' } })
    assert.lengthOf(await Quote.query().where('projectId', project.id), 2)
  })

  test('refuses once payment is authorized', async ({ client, assert }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    const setup1 = await pay(client, project, quote, grant)

    setup1.assertStatus(200)

    const response = await reopen(client, project, quote, grant)

    response.assertStatus(409)
    assert.lengthOf(await Quote.query().where('projectId', project.id), 1)
  })

  test('an expired, released checkout no longer blocks it', async ({ client }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    const setup2 = await pay(client, project, quote, grant)

    setup2.assertStatus(200)
    // The hold expired with no manufacturer accepting: order cancelled, hold released.
    await expireCheckoutSession(await CheckoutSession.findByOrFail('quoteId', quote.id))

    const response = await reopen(client, project, quote, grant)

    response.assertStatus(200)
  })

  test('abandons a pay attempt still waiting on 3D Secure', async ({ client, assert }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    fakePaymentGateway.requireActionOnNextAuthorize()
    const setup3 = await pay(client, project, quote, grant)

    setup3.assertStatus(202)

    const response = await reopen(client, project, quote, grant)

    response.assertStatus(200)
    const session = await CheckoutSession.findByOrFail('quoteId', quote.id)
    assert.equal(session.status, 'failed')
    const payment = await Payment.firstOrFail()
    assert.equal(payment.status, 'failed')
    assert.lengthOf(await Order.all(), 0)
  })

  test('the superseded accepted revision can no longer be paid', async ({ client, assert }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    const setup4 = await reopen(client, project, quote, grant)

    setup4.assertStatus(200)

    const paid = await pay(client, project, quote, grant)
    const paypal = await client
      .post(`/v1/projects/${project.uuid}/quotes/${quote.uuid}/paypal-order`)
      .header('x-project-grant', grant)

    paid.assertStatus(409)
    paypal.assertStatus(409)
    assert.lengthOf(await Order.all(), 0)
  })

  test('refuses a stale or rejected revision', async ({ client }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    quote.status = 'rejected'
    await quote.save()

    const response = await reopen(client, project, quote, grant)

    response.assertStatus(409)
  })

  test('404s with another project’s grant', async ({ client }) => {
    const { project, quote } = await createAcceptedQuote()
    const other = await createAcceptedQuote()

    const response = await reopen(client, project, quote, other.grant)

    response.assertStatus(404)
  })

  test('refuses a manufacturer’s custom project', async ({ client }) => {
    const { project, quote, grant } = await createAcceptedQuote()
    project.source = 'manual'
    await project.save()

    const response = await reopen(client, project, quote, grant)

    response.assertStatus(409)
  })
})

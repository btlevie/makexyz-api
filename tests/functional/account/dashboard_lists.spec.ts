import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Customer from '#models/customer'
import Order from '#models/order'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import QuoteItem from '#models/quote_item'
import User from '#models/user'
import { generateOrderNumber } from '#services/order_number_service'
import { signupCustomer } from '#tests/helpers/signup'

async function signup(client: any) {
  const email = `dashboard-${string.uuid()}@test.com`
  const response = await signupCustomer(client, {
    firstName: 'Dash',
    lastName: 'Board',
    email,
    password: 'password123',
  })
  response.assertStatus(200)
  const user = await User.findByOrFail('email', email)
  const customer = await Customer.findByOrFail('userId', user.id)
  return { session: response.session(), user, customer }
}

async function quoteFor(
  customerId: number | null,
  options: {
    status?: Quote['status']
    projectStatus?: Project['status']
    withPart?: boolean
    title?: string | null
    originQuoteId?: number | null
    revision?: number
    project?: Project
  } = {}
) {
  const project =
    options.project ??
    (await Project.create({
      uuid: string.uuid(),
      customerId,
      status: options.projectStatus ?? 'quoted',
      source: 'instant_quote',
      title: options.title ?? null,
    }))
  const quote = await Quote.create({
    uuid: string.uuid(),
    projectId: project.id,
    status: options.status ?? 'draft',
    revision: options.revision ?? 1,
    originQuoteId: options.originQuoteId ?? null,
    generatedBy: 'system',
    tax: '0.00',
    subtotal: '40.00',
    total: '40.00',
  })
  if (options.withPart ?? true) {
    const file = await ProjectFile.create({
      uuid: string.uuid(),
      projectId: project.id,
      fileStorageKey: `projects/${project.uuid}/${string.uuid()}.step`,
      originalName: 'bracket.step',
      mimeType: 'model/step',
      fileSize: 1000,
      technology: 'fdm',
      status: 'completed',
    })
    await QuoteItem.create({
      quoteId: quote.id,
      projectFileId: file.id,
      itemType: 'part',
      lineKind: 'part',
      description: 'bracket.step',
      quantity: 2,
      unitPrice: '20.00',
      total: '40.00',
    })
  }
  return { project, quote }
}

async function orderFor(customerId: number, project: Project, quoteId: number | null = null) {
  return Order.create({
    uuid: string.uuid(),
    projectId: project.id,
    customerId,
    quoteId,
    orderNumber: await generateOrderNumber(),
    subtotal: '40.00',
    tax: '0.00',
    total: '40.00',
    status: 'open',
  })
}

test.group('Account | dashboard lists', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('both lists need a session', async ({ client }) => {
    ;(await client.get('/v1/account/quotes')).assertStatus(401)
    ;(await client.get('/v1/account/orders')).assertStatus(401)
  })

  test("lists the customer's own quotes, never another customer's", async ({
    client,
    assert,
  }) => {
    const me = await signup(client)
    const other = await signup(client)
    const { quote, project } = await quoteFor(me.customer.id, { title: 'Bracket v3' })
    await quoteFor(other.customer.id)

    const response = await client.get('/v1/account/quotes').withSession(me.session)

    response.assertStatus(200)
    const rows = response.body().data
    assert.lengthOf(rows, 1)
    assert.equal(rows[0].uuid, quote.uuid)
    assert.equal(rows[0].projectUuid, project.uuid)
    assert.equal(rows[0].name, 'Bracket v3')
    assert.equal(rows[0].partCount, 1)
    assert.equal(rows[0].total, '40.00')
  })

  test('falls back to the first part name when the quote has no title', async ({
    client,
    assert,
  }) => {
    const me = await signup(client)
    await quoteFor(me.customer.id)

    const response = await client.get('/v1/account/quotes').withSession(me.session)

    assert.equal(response.body().data[0].name, 'bracket.step')
  })

  test('leaves out cancelled projects, empty drafts, rejected and ordered quotes', async ({
    client,
    assert,
  }) => {
    const me = await signup(client)
    await quoteFor(me.customer.id, { projectStatus: 'cancelled' })
    await quoteFor(me.customer.id, { withPart: false })
    await quoteFor(me.customer.id, { status: 'rejected' })
    const ordered = await quoteFor(me.customer.id, { status: 'accepted' })
    await orderFor(me.customer.id, ordered.project, ordered.quote.id)
    const kept = await quoteFor(me.customer.id, { status: 'needs_review', withPart: false })
    kept.quote.reviewRequest = { submittedAt: new Date().toISOString(), quantities: {}, note: null }
    await kept.quote.save()

    const response = await client.get('/v1/account/quotes').withSession(me.session)

    const rows = response.body().data
    assert.deepEqual(
      rows.map((row: any) => row.uuid),
      [kept.quote.uuid]
    )
  })

  test('shows only the latest revision of each lineage, and each split lineage', async ({
    client,
    assert,
  }) => {
    const me = await signup(client)
    const first = await quoteFor(me.customer.id)
    const revised = await quoteFor(me.customer.id, {
      project: first.project,
      originQuoteId: first.quote.id,
      revision: 2,
    })
    const split = await quoteFor(me.customer.id, { project: first.project })

    const response = await client.get('/v1/account/quotes').withSession(me.session)

    const uuids = response.body().data.map((row: any) => row.uuid)
    assert.sameMembers(uuids, [revised.quote.uuid, split.quote.uuid])
  })

  test("lists the customer's own orders, newest first", async ({ client, assert }) => {
    const me = await signup(client)
    const other = await signup(client)
    const a = await quoteFor(me.customer.id)
    const older = await orderFor(me.customer.id, a.project)
    const b = await quoteFor(me.customer.id)
    const newer = await orderFor(me.customer.id, b.project)
    const c = await quoteFor(other.customer.id)
    await orderFor(other.customer.id, c.project)

    const response = await client.get('/v1/account/orders').withSession(me.session)

    response.assertStatus(200)
    const rows = response.body().data
    assert.deepEqual(
      rows.map((row: any) => row.orderNumber),
      [newer.orderNumber, older.orderNumber]
    )
    assert.equal(rows[0].projectUuid, b.project.uuid)
    assert.exists(rows[0].createdAt)
  })

  test('a user with no customer record gets empty lists', async ({ client, assert }) => {
    const me = await signup(client)
    await me.customer.delete()

    const quotes = await client.get('/v1/account/quotes').withSession(me.session)
    const orders = await client.get('/v1/account/orders').withSession(me.session)

    quotes.assertStatus(200)
    orders.assertStatus(200)
    assert.deepEqual(quotes.body().data, [])
    assert.deepEqual(orders.body().data, [])
  })

  test('updates the signed-in user name', async ({ client, assert }) => {
    const me = await signup(client)

    const response = await client
      .patch('/v1/account/profile')
      .withSession(me.session)
      .json({ fullName: '  Dana Maker ' })

    response.assertStatus(200)
    assert.equal(response.body().data.fullName, 'Dana Maker')
    await me.user.refresh()
    assert.equal(me.user.fullName, 'Dana Maker')
  })

  test('rejects an empty name', async ({ client }) => {
    const me = await signup(client)

    const response = await client
      .patch('/v1/account/profile')
      .withSession(me.session)
      .json({ fullName: '   ' })

    response.assertStatus(422)
  })
})

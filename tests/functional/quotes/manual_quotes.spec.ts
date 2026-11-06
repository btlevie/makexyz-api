import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { DateTime } from 'luxon'
import Conversation from '#models/conversation'
import Message from '#models/message'
import MessagingRiskProfile from '#models/messaging_risk_profile'
import ModerationCase from '#models/moderation_case'
import type Project from '#models/project'
import Quote from '#models/quote'
import { clearRuleConfigCache } from '#services/moderation/rule_registry'
import { createManualProject } from '#services/manual_project_service'
import { expireManualQuotes } from '#services/manual_quote_service'
import { activeVendor, startInquiry, verifiedCustomer } from '#tests/helpers/messaging'
import { makePayoutReady } from '#tests/helpers/payouts'
import { expectStatus, signupAs } from '#tests/helpers/vendors'

function dataOf(response: any) {
  return response.body().data
}

const LINES = [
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
async function manualProject(client: any) {
  const customer = await verifiedCustomer(client)
  const vendor = await activeVendor(client)
  await makePayoutReady(vendor.vendor)
  const started = await startInquiry(client, customer.session, vendor.vendor)
  started.assertStatus(201)
  const conversation = await Conversation.findByOrFail('uuid', dataOf(started).conversation.uuid)
  const project = await createManualProject(vendor.vendor, conversation, {}, vendor.user.id)
  return { customer, vendor, conversation, project }
}

function quotesPath(project: Project, rest = '') {
  return `/v1/vendor/projects/${project.uuid}/quotes${rest}`
}

async function draft(
  client: any,
  session: any,
  project: Project,
  body: Record<string, unknown> = {}
) {
  const response = await client
    .post(quotesPath(project))
    .withSession(session)
    .json({
      lines: LINES,
      quotedDestinationCountry: 'US',
      quotedDestinationPostalCode: '94110',
      ...body,
    })
  response.assertStatus(201)
  return dataOf(response)
}

function send(client: any, session: any, project: Project, uuid: string, body = {}) {
  return client
    .post(quotesPath(project, `/${uuid}/send`))
    .withSession(session)
    .json(body)
}

test.group('Manual quotes | authoring and sending', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    clearRuleConfigCache()
    return async () => {
      drive.restore('s3')
      clearRuleConfigCache()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('a draft computes its own totals and the vendor sees the expected payout', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project } = await manualProject(client)
    const quote = await draft(client, vendor.session, project, { total: '1.00' })

    assert.equal(quote.revision, 1)
    assert.equal(quote.status, 'draft')
    assert.equal(quote.subtotal, '65.00')
    assert.equal(quote.shipping, '15.00')
    assert.equal(quote.tax, '0.00')
    assert.equal(quote.total, '80.00')
    assert.equal(quote.commissionRate, '15.00')
    // 25.00 x 0.85 + 40.00 x 0.85 + 15.00 shipping in full.
    assert.equal(quote.expectedPayout, '70.25')
    assert.deepEqual(
      quote.lines.map((line: any) => [line.lineKind, line.total]),
      [
        ['part', '25.00'],
        ['service', '40.00'],
        ['shipping', '15.00'],
      ]
    )

    // The customer never sees a draft.
    const seen = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .withSession(customer.session)
    seen.assertStatus(200)
    assert.lengthOf(dataOf(seen), 0)

    // Only one draft at a time.
    const second = await client
      .post(quotesPath(project))
      .withSession(vendor.session)
      .json({ lines: LINES, quotedDestinationCountry: 'US' })
    second.assertStatus(409)
  })

  test('a draft can be edited (lines replaced) and deleted', async ({ client, assert }) => {
    const { vendor, project } = await manualProject(client)
    const quote = await draft(client, vendor.session, project)

    const updated = await client
      .patch(quotesPath(project, `/${quote.uuid}`))
      .withSession(vendor.session)
      .json({
        notes: 'Lead time is about a week.',
        lines: [
          { lineKind: 'part', description: 'Bracket', quantity: 10, unitPrice: '9.99' },
          { lineKind: 'shipping', description: 'Pickup', quantity: 1, unitPrice: '0.00' },
        ],
      })
    updated.assertStatus(200)
    assert.equal(dataOf(updated).total, '99.90')
    assert.lengthOf(dataOf(updated).lines, 2)
    assert.equal(dataOf(updated).notes, 'Lead time is about a week.')

    const removed = await client
      .delete(quotesPath(project, `/${quote.uuid}`))
      .withSession(vendor.session)
    removed.assertStatus(204)
    assert.isNull(await Quote.findBy('uuid', quote.uuid))
  })

  test('sending needs a part or service line and exactly one shipping line', async ({ client }) => {
    const { vendor, project } = await manualProject(client)
    const quote = await draft(client, vendor.session, project, { lines: [LINES[0]] })
    await expectStatus(send(client, vendor.session, project, quote.uuid), 422)

    await client
      .patch(quotesPath(project, `/${quote.uuid}`))
      .withSession(vendor.session)
      .json({ lines: [LINES[0], LINES[2], LINES[2]] })
    await expectStatus(send(client, vendor.session, project, quote.uuid), 422)

    await client
      .patch(quotesPath(project, `/${quote.uuid}`))
      .withSession(vendor.session)
      .json({ lines: [LINES[2]] })
    await expectStatus(send(client, vendor.session, project, quote.uuid), 422)
  })

  test("a vendor who can't be paid can't send", async ({ client, assert }) => {
    const { vendor, project } = await manualProject(client)
    vendor.vendor.merge({
      payoutProvider: null,
      stripeAccountId: null,
      stripePayoutsEnabled: false,
    })
    await vendor.vendor.save()
    const quote = await draft(client, vendor.session, project)

    const response = await send(client, vendor.session, project, quote.uuid)
    response.assertStatus(409)
    assert.include(response.body().error, 'how you get paid')
  })

  test('sending snapshots the quote, marks the project quoted and tells the thread', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project, conversation } = await manualProject(client)
    const quote = await draft(client, vendor.session, project)

    const response = await send(client, vendor.session, project, quote.uuid, { expiresInDays: 10 })
    response.assertStatus(200)
    const sent = dataOf(response)
    assert.equal(sent.status, 'sent')
    assert.equal(sent.commissionRate, '15.00')
    assert.closeTo(DateTime.fromISO(sent.expiresAt).diffNow('days').days, 10, 0.01)

    const stored = await Quote.findByOrFail('uuid', quote.uuid)
    assert.equal(Number(stored.commissionRate), 15)
    assert.isNotNull(stored.sentAt)
    await project.refresh()
    assert.equal(project.status, 'quoted')

    const note = await Message.query()
      .where('conversationId', conversation.id)
      .where('kind', 'quote_ref')
      .firstOrFail()
    assert.equal(note.refUuid, quote.uuid)
    assert.include(note.body, '80.00')

    // The customer sees it now, with the ref by uuid in the thread.
    const seen = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .withSession(customer.session)
    assert.deepEqual(
      dataOf(seen).map((q: any) => q.uuid),
      [quote.uuid]
    )
    const thread = await client
      .get(`/v1/conversations/${conversation.uuid}/messages`)
      .withSession(customer.session)
    const ref = dataOf(thread).find((message: any) => message.ref)?.ref
    assert.deepEqual(ref, { type: 'quote', uuid: quote.uuid })

    // A sent quote is no longer editable.
    const edit = await client
      .patch(quotesPath(project, `/${quote.uuid}`))
      .withSession(vendor.session)
      .json({ notes: 'changed' })
    edit.assertStatus(409)
  })

  test('a new revision supersedes the previous sent one', async ({ client, assert }) => {
    const { customer, vendor, project } = await manualProject(client)
    const first = await draft(client, vendor.session, project)
    await expectStatus(send(client, vendor.session, project, first.uuid), 200)

    const second = await draft(client, vendor.session, project, {
      lines: [
        { lineKind: 'part', description: 'Bracket', quantity: 2, unitPrice: '11.00' },
        LINES[2],
      ],
    })
    assert.equal(second.revision, 2)
    // Still only revision 1 for the customer while 2 is a draft.
    const during = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .withSession(customer.session)
    assert.deepEqual(
      dataOf(during).map((q: any) => q.uuid),
      [first.uuid]
    )
    await expectStatus(send(client, vendor.session, project, second.uuid), 200)
    const oldQuote = await Quote.findByOrFail('uuid', first.uuid)
    const newQuote = await Quote.findByOrFail('uuid', second.uuid)
    assert.equal(oldQuote.status, 'rejected')
    assert.equal(oldQuote.rejectionReason, 'superseded')
    assert.equal(oldQuote.supersededByQuoteId, newQuote.id)
    assert.equal(newQuote.originQuoteId, oldQuote.id)
    assert.lengthOf(await Quote.query().where('projectId', project.id).where('status', 'sent'), 1)

    const after = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .withSession(customer.session)
    assert.deepEqual(
      dataOf(after).map((q: any) => q.uuid),
      [second.uuid]
    )
  })

  test('quote text with contact details is refused and stays a draft', async ({
    client,
    assert,
  }) => {
    const { vendor, project } = await manualProject(client)
    const quote = await draft(client, vendor.session, project, {
      notes: 'Pay me directly and save the fee - email jo.maker@gmail.com',
    })
    const response = await send(client, vendor.session, project, quote.uuid)
    response.assertStatus(422)
    assert.equal(response.body().code, 'moderation_blocked')
    const stored = await Quote.findByOrFail('uuid', quote.uuid)
    assert.equal(stored.status, 'draft')
  })

  test("a restricted vendor's quote waits for a moderator, whose approval sends it", async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project, conversation } = await manualProject(client)
    const { session: adminSession } = await signupAs(client, 'admin')
    await MessagingRiskProfile.create({ vendorId: vendor.vendor.id, trustTier: 'restricted' })
    const quote = await draft(client, vendor.session, project, { notes: 'Ready in a week.' })

    const response = await send(client, vendor.session, project, quote.uuid)
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'needs_review')
    assert.equal(dataOf(response).reviewReason, 'moderation')
    const hidden = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .withSession(customer.session)
    assert.lengthOf(dataOf(hidden), 0)

    const stored = await Quote.findByOrFail('uuid', quote.uuid)
    const moderationCase = await ModerationCase.query()
      .where('subjectType', 'quote')
      .where('subjectId', stored.id)
      .firstOrFail()
    const approved = await client
      .post(`/v1/admin/moderation/cases/${moderationCase.uuid}/approve`)
      .withSession(adminSession)
      .json({})
    approved.assertStatus(200)

    await stored.refresh()
    assert.equal(stored.status, 'sent')
    assert.isNotNull(
      await Message.query()
        .where('conversationId', conversation.id)
        .where('kind', 'quote_ref')
        .first()
    )
  })

  test('unusual quotes are sent but open an outlier case', async ({ client, assert }) => {
    const { vendor, project } = await manualProject(client)
    const first = await draft(client, vendor.session, project)
    await expectStatus(send(client, vendor.session, project, first.uuid), 200)
    assert.lengthOf(await ModerationCase.query().where('source', 'quote_outlier'), 0)

    const second = await draft(client, vendor.session, project, {
      lines: [
        { lineKind: 'part', description: 'Bracket', quantity: 2, unitPrice: '900.00' },
        LINES[2],
      ],
    })
    const response = await send(client, vendor.session, project, second.uuid)
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'sent')

    const outlier = await ModerationCase.query().where('source', 'quote_outlier').firstOrFail()
    assert.equal(outlier.subjectType, 'quote')
    assert.equal(outlier.vendorId, vendor.vendor.id)
    assert.include((outlier.details as any).reasons, 'revision_jump')
  })

  test('sent quotes expire after their validity', async ({ client, assert }) => {
    const { vendor, project, conversation } = await manualProject(client)
    const quote = await draft(client, vendor.session, project)
    await expectStatus(send(client, vendor.session, project, quote.uuid), 200)
    await Quote.query()
      .where('uuid', quote.uuid)
      .update({ expires_at: DateTime.now().minus({ minutes: 1 }).toSQL() })

    assert.equal(await expireManualQuotes(), 1)
    const stored = await Quote.findByOrFail('uuid', quote.uuid)
    assert.equal(stored.status, 'rejected')
    assert.equal(stored.rejectionReason, 'abandoned')
    await project.refresh()
    assert.equal(project.status, 'draft')
    const notes = await Message.query()
      .where('conversationId', conversation.id)
      .where('kind', 'quote_ref')
    assert.lengthOf(notes, 2)
    assert.equal(await expireManualQuotes(), 0)
  })

  test('lines can only name files in this project, and other vendors get a 404', async ({
    client,
  }) => {
    const { vendor, project } = await manualProject(client)
    const bad = await client
      .post(quotesPath(project))
      .withSession(vendor.session)
      .json({
        quotedDestinationCountry: 'US',
        lines: [{ ...LINES[0], projectFileUuid: '00000000-0000-4000-8000-000000000000' }, LINES[2]],
      })
    bad.assertStatus(422)

    const other = await activeVendor(client, 'Other Shop')
    await expectStatus(client.get(quotesPath(project)).withSession(other.session), 404)
  })

  test("a custom quote can't go through the instant-quote configure, accept or checkout", async ({
    client,
  }) => {
    const { customer, vendor, project } = await manualProject(client)
    const quote = await draft(client, vendor.session, project)
    await expectStatus(send(client, vendor.session, project, quote.uuid), 200)

    const base = `/v1/projects/${project.uuid}/quotes/${quote.uuid}`
    await expectStatus(client.patch(`${base}/accept`).withSession(customer.session), 409)
    await expectStatus(
      client
        .patch(`${base}/configure`)
        .withSession(customer.session)
        .json({ destinationCountry: 'US', shippingMethod: 'free', productionTimeBusinessDays: 5 }),
      409
    )
    await expectStatus(
      client
        .post(`${base}/pay`)
        .withSession(customer.session)
        .json({ provider: 'stripe', providerToken: 'pm_card_visa' }),
      404
    )
  })
})

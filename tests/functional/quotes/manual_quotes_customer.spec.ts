import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { DateTime } from 'luxon'
import Address from '#models/address'
import Message from '#models/message'
import Quote from '#models/quote'
import { clearRuleConfigCache } from '#services/moderation/rule_registry'
import { fakeTaxCalculator } from '#services/tax_calculator_service'
import { verifiedCustomer } from '#tests/helpers/messaging'
import { dataOf, manualProject, QUOTE_LINES, sentQuote } from '#tests/helpers/manual_quotes'
import { expectStatus } from '#tests/helpers/vendors'

const ADDRESS = {
  shippingRecipientName: 'Sam Customer',
  shippingLine1: '500 Valencia St',
  shippingCity: 'San Francisco',
  shippingState: 'CA',
  shippingPostalCode: '94110',
}

function configure(
  client: any,
  session: any,
  projectUuid: string,
  quoteUuid: string,
  body: object
) {
  return client
    .patch(`/v1/projects/${projectUuid}/quotes/${quoteUuid}/configure`)
    .withSession(session)
    .json(body)
}

function decline(client: any, session: any, projectUuid: string, quoteUuid: string, body = {}) {
  return client
    .patch(`/v1/projects/${projectUuid}/quotes/${quoteUuid}/decline`)
    .withSession(session)
    .json(body)
}

test.group('Manual quotes | the customer side', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    clearRuleConfigCache()
    fakeTaxCalculator.reset()
    return async () => {
      drive.restore('s3')
      clearRuleConfigCache()
      fakeTaxCalculator.reset()
      await limiter.clear(['memory'])
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('the customer sees the sent quote with the vendor and its validity, never the commission', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)

    const list = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .withSession(customer.session)
    list.assertStatus(200)
    const [quote] = dataOf(list)
    assert.equal(quote.uuid, sent.uuid)
    assert.equal(quote.manual.vendor.displayName, 'Acme Print')
    assert.equal(quote.manual.vendor.profileSlug, vendor.vendor.profileSlug)
    assert.isString(quote.manual.expiresAt)
    assert.deepEqual(quote.manual.quotedDestination, { country: 'US', postalCode: '94110' })
    assert.deepEqual(
      quote.items.map((item: any) => item.lineKind),
      ['part', 'service', 'shipping']
    )
    const raw = JSON.stringify(list.body())
    assert.notInclude(raw, 'commission')
    assert.notInclude(raw, 'expectedPayout')

    const show = await client
      .get(`/v1/projects/${project.uuid}/quotes/${sent.uuid}`)
      .withSession(customer.session)
    show.assertStatus(200)
    assert.equal(dataOf(show).uuid, sent.uuid)
  })

  test('a draft is visible to its vendor but not the customer, even by uuid', async ({
    client,
  }) => {
    const { customer, vendor, project } = await manualProject(client)
    const drafted = await client
      .post(`/v1/vendor/projects/${project.uuid}/quotes`)
      .withSession(vendor.session)
      .json({ lines: QUOTE_LINES, quotedDestinationCountry: 'US' })
    const path = `/v1/projects/${project.uuid}/quotes/${dataOf(drafted).uuid}`
    await expectStatus(client.get(path).withSession(customer.session), 404)
    await expectStatus(client.get(path).withSession(vendor.session), 200)
  })

  test('configuring sets the address and tax on the vendor lines, in place', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)

    const response = await configure(client, customer.session, project.uuid, sent.uuid, ADDRESS)
    response.assertStatus(200)
    const configured = dataOf(response)
    assert.equal(configured.uuid, sent.uuid)
    assert.equal(configured.status, 'sent')
    // The fake tax calculator charges 8% on every line: 80.00 -> 6.40.
    assert.equal(Number(configured.tax), 6.4)
    assert.equal(Number(configured.total), 86.4)
    assert.isNull(configured.shippingMethod)
    assert.isNull(configured.productionTimeBusinessDays)
    assert.equal(configured.shippingAddress.postalCode, '94110')

    const stored = await Quote.findByOrFail('uuid', sent.uuid)
    assert.match(stored.stripeTaxCalculationId!, /^fake_tax_/)
    assert.equal(stored.revision, 1)
    assert.lengthOf(await Quote.query().where('projectId', project.id), 1)
    const address = await Address.findOrFail(stored.addressId!)
    assert.equal(address.customerId, customer.customer.id)
    assert.equal(address.country, 'US')

    // A ZIP+4 in the same ZIP matches.
    const again = await configure(client, customer.session, project.uuid, sent.uuid, {
      ...ADDRESS,
      shippingPostalCode: '94110-1234',
    })
    again.assertStatus(200)
  })

  test('the address must match where the vendor priced shipping to', async ({ client, assert }) => {
    const { customer, vendor, project } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)

    const otherZip = await configure(client, customer.session, project.uuid, sent.uuid, {
      ...ADDRESS,
      shippingPostalCode: '10001',
    })
    otherZip.assertStatus(422)
    assert.include(otherZip.body().error, 're-quote')

    const otherCountry = await configure(client, customer.session, project.uuid, sent.uuid, {
      ...ADDRESS,
      destinationCountry: 'CA',
    })
    otherCountry.assertStatus(422)

    const saved = await Address.create({
      uuid: '11111111-1111-4111-8111-111111111111',
      ownerType: 'customer',
      customerId: customer.customer.id,
      recipientName: 'Sam',
      line1: '1 Queen St',
      city: 'Toronto',
      postalCode: 'M5H 2N2',
      country: 'CA',
      isDefault: false,
    })
    const savedAbroad = await configure(client, customer.session, project.uuid, sent.uuid, {
      addressUuid: saved.uuid,
    })
    savedAbroad.assertStatus(422)

    const stored = await Quote.findByOrFail('uuid', sent.uuid)
    assert.isNull(stored.addressId)
  })

  test("only the project's customer can configure or decline", async ({ client }) => {
    const { vendor, project } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)
    const stranger = await verifiedCustomer(client)

    await expectStatus(configure(client, vendor.session, project.uuid, sent.uuid, ADDRESS), 403)
    await expectStatus(decline(client, vendor.session, project.uuid, sent.uuid), 403)
    await expectStatus(configure(client, stranger.session, project.uuid, sent.uuid, ADDRESS), 404)
    await expectStatus(decline(client, stranger.session, project.uuid, sent.uuid), 404)
  })

  test('an expired or superseded quote can no longer be configured', async ({ client }) => {
    const { customer, vendor, project } = await manualProject(client)
    const first = await sentQuote(client, vendor.session, project)
    await Quote.query()
      .where('uuid', first.uuid)
      .update({ expires_at: DateTime.now().minus({ minutes: 1 }).toSQL() })
    await expectStatus(configure(client, customer.session, project.uuid, first.uuid, ADDRESS), 409)

    await Quote.query()
      .where('uuid', first.uuid)
      .update({ expires_at: DateTime.now().plus({ days: 5 }).toSQL() })
    const second = await sentQuote(client, vendor.session, project)
    await expectStatus(configure(client, customer.session, project.uuid, first.uuid, ADDRESS), 409)
    await expectStatus(configure(client, customer.session, project.uuid, second.uuid, ADDRESS), 200)
  })

  test('declining rejects the quote, tells the thread, and sends the reason as a moderated message', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project, conversation } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)

    const response = await decline(client, customer.session, project.uuid, sent.uuid, {
      reason: 'A bit over budget - could you do it in PLA instead?',
    })
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'rejected')
    assert.equal(dataOf(response).manual.rejectionReason, 'declined')
    await project.refresh()
    assert.equal(project.status, 'draft')

    const note = await Message.query()
      .where('conversationId', conversation.id)
      .where('kind', 'quote_ref')
      .where('body', 'like', '%declined%')
      .firstOrFail()
    assert.equal(note.refUuid, sent.uuid)
    const reason = await Message.query()
      .where('conversationId', conversation.id)
      .where('senderCustomerId', customer.customer.id)
      .where('body', 'like', '%PLA instead%')
      .firstOrFail()
    assert.equal(reason.status, 'delivered')

    // Declined is final for that quote; the vendor can send a new revision.
    await expectStatus(decline(client, customer.session, project.uuid, sent.uuid), 409)
    const next = await sentQuote(client, vendor.session, project)
    assert.equal(next.revision, 2)
  })

  test('a decline reason with contact details is blocked, but the decline stands', async ({
    client,
    assert,
  }) => {
    const { customer, vendor, project, conversation } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)

    const response = await decline(client, customer.session, project.uuid, sent.uuid, {
      reason: 'Too pricey. Email me at sam.customer@gmail.com and we can sort it out',
    })
    response.assertStatus(200)
    assert.equal(dataOf(response).status, 'rejected')
    const reason = await Message.query()
      .where('conversationId', conversation.id)
      .where('senderCustomerId', customer.customer.id)
      .where('body', 'like', '%sam.customer%')
      .firstOrFail()
    assert.equal(reason.status, 'blocked')
  })

  test('the instant-quote-only endpoints still refuse a custom quote', async ({ client }) => {
    const { customer, vendor, project } = await manualProject(client)
    const sent = await sentQuote(client, vendor.session, project)
    const base = `/v1/projects/${project.uuid}/quotes/${sent.uuid}`
    await expectStatus(client.patch(`${base}/accept`).withSession(customer.session), 409)
    await expectStatus(
      client.get(`${base}/production-time-options`).withSession(customer.session),
      409
    )
  })
})

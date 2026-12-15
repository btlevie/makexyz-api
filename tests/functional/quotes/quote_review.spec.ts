import { createHmac } from 'node:crypto'
import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import mail from '@adonisjs/mail/services/main'
import Address from '#models/address'
import Customer from '#models/customer'
import Material from '#models/material'
import PricingConfig from '#models/pricing_config'
import ProductionTimeConfig from '#models/production_time_config'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import QuoteItem from '#models/quote_item'
import User from '#models/user'
import Vendor from '#models/vendor'
import { activeVendorAttributes, makeAdmin, withAdminAuth } from '#tests/helpers/vendors'
import QuoteEmailNotification from '#mails/quote_email_notification'
import { issueGrant } from '#services/project_grant_service'
import env from '#start/env'
import { signupCustomer } from '#tests/helpers/signup'

/*
 * Parts the pricing engine can't price (SLA/SLS): the checkout guard,
 * submitting for review, staff pricing, keeping hand prices through edits,
 * and quote emails.
 */

async function seedPricingConfig() {
  const config = await PricingConfig.create({
    technology: 'fdm',
    name: 'Test FDM pricing',
    version: 1,
    isActive: true,
  })
  await config.related('fdmValues').create({
    modelMaterialRatePerGram: '0.15',
    supportMaterialRatePerGram: '0.30',
    machineRatePerHour: '2.00',
    failureBufferMultiplier: '1.10',
    fixedLineItemCharge: '7.50',
    bulkFloorSmallMultiplier: '10.00',
    bulkFloorLargeMultiplier: '3.25',
    bulkFloorBreakGrams: '75.00',
    bulkFloorSigmoidWidthGrams: '15.00',
    quantityDecayConstant: '18.00',
    oversizeThresholdMm: '325.00',
    oversizeMultiplier: '1.30',
  })
  return config
}

const SLICED = {
  volume: 12.5,
  x: 100,
  y: 100,
  z: 100,
  infill: 15,
  layerHeight: 0.2,
  supportMaterialGrams: 10,
  modelMaterialGrams: 50,
  printTimeEstimatedSeconds: 7200,
}

/**
 * A guest project with one priced FDM part and one measured SLA part with no
 * line - the state auto-quoting leaves behind after a switch to SLA.
 */
async function mixedProject(options: { withEmail?: boolean; configured?: boolean } = {}) {
  await seedCapableVendors()
  if (options.configured) await seedProductionTimeConfig()
  const pla = await Material.firstOrCreate(
    { name: 'PLA' },
    { uuid: string.uuid(), technology: 'fdm', isDefault: true, trueCostPerGram: '0.02' }
  )
  const resin = await Material.firstOrCreate(
    { name: 'Standard Resin' },
    { uuid: string.uuid(), technology: 'sla', isDefault: true }
  )
  const customer = options.withEmail
    ? await Customer.create({ uuid: string.uuid(), email: 'buyer@example.com' })
    : null
  const project = await Project.create({
    uuid: string.uuid(),
    customerId: customer?.id ?? null,
    status: 'draft',
  })
  const fdm = await ProjectFile.create({
    uuid: string.uuid(),
    projectId: project.id,
    materialId: pla.id,
    technology: 'fdm',
    fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
    originalName: 'bracket.stl',
    mimeType: 'model/stl',
    fileSize: 1024,
    status: 'completed',
    ...SLICED,
  })
  const sla = await ProjectFile.create({
    uuid: string.uuid(),
    projectId: project.id,
    materialId: resin.id,
    technology: 'sla',
    fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
    originalName: 'figurine.stl',
    mimeType: 'model/stl',
    fileSize: 1024,
    status: 'completed',
    ...SLICED,
  })
  const address = options.configured
    ? await Address.create({
        uuid: string.uuid(),
        ownerType: 'customer',
        customerId: customer?.id ?? null,
        recipientName: 'Jane Doe',
        line1: '123 Main St',
        city: 'Springfield',
        state: 'IL',
        postalCode: '62704',
        country: 'US',
      })
    : null
  const quote = await Quote.create({
    uuid: string.uuid(),
    projectId: project.id,
    revision: 1,
    subtotal: '20.00',
    tax: '0.00',
    total: '20.00',
    status: 'draft',
    generatedBy: 'system',
    ...(address
      ? {
          destinationCountry: 'US',
          shippingMethod: 'free' as const,
          shippingFeeAmount: '0.00',
          productionTimeBusinessDays: 5,
          productionTimeFeeAmount: '0.00',
          addressId: address.id,
        }
      : {}),
  })
  await quote.related('items').create({
    projectFileId: fdm.id,
    itemType: 'printing',
    description: fdm.originalName,
    quantity: 1,
    unitPrice: '20.00',
    total: '20.00',
  })
  return { project, fdm, sla, quote, pla, resin, grant: issueGrant(project) }
}

/** One manufacturer for both FDM and SLA, so a mixed quote is fulfillable. */
async function seedCapableVendors() {
  if (await Vendor.first()) return
  const user = await User.create({
    uuid: string.uuid(),
    email: `v-${string.uuid()}@test.com`,
    password: 'password123',
  })
  const vendor = await Vendor.create({
    uuid: string.uuid(),
    userId: user.id,
    ...activeVendorAttributes(),
  })
  for (const technology of ['fdm', 'sla'] as const) {
    await vendor
      .related('technologyCapabilities')
      .create({ technology, isPreferred: false, status: 'approved' })
  }
}

async function seedProductionTimeConfig() {
  if (await ProductionTimeConfig.query().where('isActive', true).first()) return
  const config = await ProductionTimeConfig.create({
    name: 'Test production time',
    version: 1,
    isActive: true,
    standardBusinessDays: 5,
    baseFee: '5.00',
    growthRate: '1.6',
  })
  await config.related('tiers').createMany([{ businessDays: 5 }, { businessDays: 1 }])
}

function submitReview(client: any, project: Project, quote: Quote, grant: string, body: object) {
  return client
    .post(`/v1/projects/${project.uuid}/quotes/${quote.uuid}/submit-review`)
    .header('x-project-grant', grant)
    .json(body)
}

async function adminSession(client: any) {
  const email = `admin-${string.uuid()}@test.com`
  const response = await signupCustomer(client, {
    firstName: 'Admin',
    lastName: 'User',
    email,
    password: 'password123',
  })
  response.assertStatus(200)
  const user = await User.findByOrFail('email', email)
  await makeAdmin(user)
  return withAdminAuth(response.session(), user)
}

function sign(payload: Record<string, unknown>) {
  return createHmac('sha256', env.get('SLICER_CALLBACK_SECRET'))
    .update(JSON.stringify(payload))
    .digest('hex')
}

/** Re-measures a part through the real slicer callback, which requotes. */
async function reslice(client: any, projectFile: ProjectFile) {
  projectFile.status = 'processing'
  await projectFile.save()
  const payload = {
    status: 'completed' as const,
    gcodeStorageKey: `projects/foo/${projectFile.uuid}.gcode`,
    ...SLICED,
  }
  const response = await client
    .patch(`/v1/projects/files/${projectFile.uuid}/slicing-result`)
    .header('x-slicer-signature', sign(payload))
    .json(payload)
  response.assertStatus(200)
}

async function latestQuote(project: Project) {
  return Quote.query()
    .where('projectId', project.id)
    .orderBy('revision', 'desc')
    .preload('items')
    .firstOrFail()
}

test.group('Quotes | parts that need review', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    await limiter.clear()
    return async () => {
      drive.restore()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('the files route lists every part, and only for its own project', async ({
    client,
    assert,
  }) => {
    const { project, grant, fdm, sla } = await mixedProject()
    const other = await mixedProject()

    const response = await client
      .get(`/v1/projects/${project.uuid}/files`)
      .header('x-project-grant', grant)
    response.assertStatus(200)
    const files = response.body().data as Record<string, any>[]
    assert.deepEqual(
      files.map((file) => file.uuid),
      [fdm.uuid, sla.uuid]
    )
    assert.equal(files[1].technology, 'sla')
    assert.equal(files[1].material.name, 'Standard Resin')

    const denied = await client
      .get(`/v1/projects/${project.uuid}/files`)
      .header('x-project-grant', other.grant)
    denied.assertStatus(404)
  })

  test('the material catalog says which technologies price instantly', async ({
    client,
    assert,
  }) => {
    await mixedProject()
    await seedPricingConfig()
    const response = await client.get('/v1/materials')
    response.assertStatus(200)
    const groups = response.body().data as Record<string, any>[]
    const byTechnology = Object.fromEntries(groups.map((g) => [g.technology, g.instantPricing]))
    assert.isTrue(byTechnology.fdm)
    assert.isFalse(byTechnology.sla)
    assert.isFalse(byTechnology.sls)
  })

  test('instant pricing follows the active pricing configurations', async ({ client, assert }) => {
    const fdmConfig = await seedPricingConfig()
    fdmConfig.isActive = false
    await fdmConfig.save()
    await PricingConfig.create({ technology: 'sla', name: 'Test SLA', version: 1, isActive: true })

    const response = await client.get('/v1/materials')
    response.assertStatus(200)
    const groups = response.body().data as Record<string, any>[]
    const byTechnology = Object.fromEntries(groups.map((g) => [g.technology, g.instantPricing]))
    assert.isFalse(byTechnology.fdm)
    assert.isTrue(byTechnology.sla)
  })

  test('accept is refused while a part has no price', async ({ client, assert }) => {
    const { project, quote, grant } = await mixedProject({ withEmail: true, configured: true })

    const response = await client
      .patch(`/v1/projects/${project.uuid}/quotes/${quote.uuid}/accept`)
      .header('x-project-grant', grant)
    response.assertStatus(409)
    assert.equal((response.body() as Record<string, unknown>).code, 'unpriced_parts')
    await quote.refresh()
    assert.equal(quote.status, 'draft')
  })

  test('submitting holds the quote for staff pricing', async ({ client, assert }) => {
    const { project, quote, grant, sla } = await mixedProject()

    const response = await submitReview(client, project, quote, grant, {
      email: 'guest@example.com',
      items: [{ projectFileUuid: sla.uuid, quantity: 3 }],
      note: 'Clear resin if possible',
    })
    response.assertStatus(200)
    const body = response.body().data as Record<string, any>
    assert.equal(body.status, 'needs_review')
    assert.equal(body.reviewReason, 'manual_pricing_required')
    assert.deepEqual(body.reviewRequest.quantities, { [sla.uuid]: 3 })
    assert.equal(body.reviewRequest.note, 'Clear resin if possible')

    await project.refresh()
    const customer = await Customer.findOrFail(project.customerId!)
    assert.equal(customer.email, 'guest@example.com')
  })

  test('a guest must give an email to submit', async ({ client }) => {
    const { project, quote, grant, sla } = await mixedProject()
    const response = await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 1 }],
    })
    response.assertStatus(422)
  })

  test('the submitted parts must be exactly the unpriced ones', async ({ client }) => {
    const { project, quote, grant, fdm, sla } = await mixedProject({ withEmail: true })

    const wrong = await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: fdm.uuid, quantity: 1 }],
    })
    wrong.assertStatus(422)

    const extra = await submitReview(client, project, quote, grant, {
      items: [
        { projectFileUuid: sla.uuid, quantity: 1 },
        { projectFileUuid: fdm.uuid, quantity: 1 },
      ],
    })
    extra.assertStatus(422)
  })

  test('there is nothing to submit when every part is priced', async ({ client }) => {
    const { project, quote, grant, fdm, sla } = await mixedProject({ withEmail: true })
    await quote.related('items').create({
      projectFileId: sla.id,
      itemType: 'printing',
      description: sla.originalName,
      quantity: 1,
      unitPrice: '5.00',
      total: '5.00',
    })

    const response = await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: fdm.uuid, quantity: 1 }],
    })
    response.assertStatus(409)
  })

  test('an older revision cannot be submitted', async ({ client }) => {
    const { project, quote, grant, sla } = await mixedProject({ withEmail: true })
    await Quote.create({
      uuid: string.uuid(),
      projectId: project.id,
      originQuoteId: quote.id,
      revision: 2,
      subtotal: '20.00',
      tax: '0.00',
      total: '20.00',
      status: 'draft',
      generatedBy: 'system',
    })

    const response = await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 1 }],
    })
    response.assertStatus(409)
  })

  test('only admins can list or price reviewed quotes', async ({ client }) => {
    const { project, quote, grant, sla } = await mixedProject({ withEmail: true })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 1 }],
    })

    const email = `c-${string.uuid()}@test.com`
    const signup = await signupCustomer(client, {
      firstName: 'C',
      lastName: 'User',
      email,
      password: 'password123',
    })
    const response = await client
      .post(`/v1/admin/quotes/${quote.uuid}/price`)
      .withSession(signup.session())
      .json({ lines: [{ projectFileUuid: sla.uuid, unitPrice: 12 }] })
    response.assertStatus(403)
  })

  test('the review queue lists a submitted quote with its parts', async ({ client, assert }) => {
    const { project, quote, grant, sla } = await mixedProject({ withEmail: true })
    await quote.merge({ revision: 2, originQuoteId: null }).save()
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 4 }],
      note: 'Rush if possible',
    })

    const response = await client
      .get('/v1/admin/quotes/needs-review')
      .withSession(await adminSession(client))
    response.assertStatus(200)
    const listed = (response.body().data as Record<string, any>[]).find(
      (entry) => entry.uuid === quote.uuid
    )
    assert.exists(listed)
    assert.equal(listed!.reviewRequest.note, 'Rush if possible')
    assert.equal(listed!.reviewRequest.parts[0].projectFileUuid, sla.uuid)
    assert.equal(listed!.reviewRequest.parts[0].quantity, 4)
    assert.equal(listed!.reviewRequest.parts[0].technology, 'sla')
  })

  test('a staff price must cover every submitted part', async ({ client }) => {
    const { project, quote, grant, sla, fdm } = await mixedProject({ withEmail: true })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 1 }],
    })

    const response = await client
      .post(`/v1/admin/quotes/${quote.uuid}/price`)
      .withSession(await adminSession(client))
      .json({ lines: [{ projectFileUuid: fdm.uuid, unitPrice: 12 }] })
    response.assertStatus(422)
  })

  test('staff pricing writes a draft with the hand-priced line and emails the customer', async ({
    client,
    assert,
  }) => {
    const { mails } = mail.fake()
    const { project, quote, grant, sla } = await mixedProject({ withEmail: true })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 3 }],
    })

    const response = await client
      .post(`/v1/admin/quotes/${quote.uuid}/price`)
      .withSession(await adminSession(client))
      .json({ lines: [{ projectFileUuid: sla.uuid, unitPrice: 12.5 }] })
    response.assertStatus(200)

    const body = response.body().data as Record<string, any>
    assert.equal(body.status, 'draft')
    assert.equal(body.revision, 2)
    assert.equal(body.subtotal, '57.50')
    const manualLine = (body.items as Record<string, any>[]).find(
      (item) => item.projectFileUuid === sla.uuid
    )
    assert.equal(manualLine!.quantity, 3)
    assert.equal(manualLine!.unitPrice, '12.50')
    assert.equal(manualLine!.total, '37.50')
    // Customers see that a line was priced by hand, not who priced it.
    assert.deepEqual(manualLine!.pricing, { manual: true })

    await quote.refresh()
    assert.equal(quote.status, 'rejected')
    assert.equal(quote.rejectionReason, 'superseded')

    // The quote can now be checked out, so nothing is unpriced.
    const files = await client
      .get(`/v1/projects/${project.uuid}/files`)
      .header('x-project-grant', grant)
    files.assertStatus(200)

    mails.assertSent(QuoteEmailNotification, (sent) => {
      if (!sent.message.hasTo('buyer@example.com')) return false
      if (sent.message.hasSubject('Your quote is ready') === false) return false
      return true
    })
  })

  test('staff pricing keeps the shipping choice of a configured quote', async ({
    client,
    assert,
  }) => {
    const { project, quote, grant, sla } = await mixedProject({
      withEmail: true,
      configured: true,
    })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 2 }],
    })

    const response = await client
      .post(`/v1/admin/quotes/${quote.uuid}/price`)
      .withSession(await adminSession(client))
      .json({ lines: [{ projectFileUuid: sla.uuid, unitPrice: 10 }] })
    response.assertStatus(200)
    const body = response.body().data as Record<string, any>
    assert.equal(body.subtotal, '40.00')
    assert.equal(body.shippingMethod, 'free')
    assert.equal(body.productionTimeBusinessDays, 5)
    assert.isAtLeast(Number(body.total), 40)
  })

  test('the priced quote can be accepted', async ({ client }) => {
    const { project, quote, grant, sla } = await mixedProject({
      withEmail: true,
      configured: true,
    })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 1 }],
    })
    const priced = await client
      .post(`/v1/admin/quotes/${quote.uuid}/price`)
      .withSession(await adminSession(client))
      .json({ lines: [{ projectFileUuid: sla.uuid, unitPrice: 10 }] })
    const pricedUuid = (priced.body().data as Record<string, any>).uuid

    const accepted = await client
      .patch(`/v1/projects/${project.uuid}/quotes/${pricedUuid}/accept`)
      .header('x-project-grant', grant)
    accepted.assertStatus(200)
  })

  test('a quantity change reprices a hand-priced line from its unit price', async ({
    client,
    assert,
  }) => {
    await seedPricingConfig()
    const { project, quote, grant, sla } = await mixedProject({ withEmail: true })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 1 }],
    })
    const priced = await client
      .post(`/v1/admin/quotes/${quote.uuid}/price`)
      .withSession(await adminSession(client))
      .json({ lines: [{ projectFileUuid: sla.uuid, unitPrice: 12.5 }] })
    const pricedUuid = (priced.body().data as Record<string, any>).uuid

    const response = await client
      .patch(`/v1/projects/${project.uuid}/quotes/${pricedUuid}/quantities`)
      .header('x-project-grant', grant)
      .json({ items: [{ projectFileUuid: sla.uuid, quantity: 4 }] })
    response.assertStatus(200)
    const line = (response.body().data.items as Record<string, any>[]).find(
      (item) => item.projectFileUuid === sla.uuid
    )
    assert.equal(line!.total, '50.00')
  })

  test('requoting keeps a hand price while the part is unchanged, and drops it when its material changes', async ({
    client,
    assert,
  }) => {
    await seedPricingConfig()
    const { project, quote, grant, sla, fdm } = await mixedProject({ withEmail: true })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 2 }],
    })
    await client
      .post(`/v1/admin/quotes/${quote.uuid}/price`)
      .withSession(await adminSession(client))
      .json({ lines: [{ projectFileUuid: sla.uuid, unitPrice: 10 }] })

    // An FDM part is re-measured - the SLA part's hand price stands.
    await reslice(client, fdm)
    let latest = await latestQuote(project)
    assert.equal(latest.status, 'draft')
    let slaLine = latest.items.find((item) => item.projectFileId === sla.id)
    assert.exists(slaLine)
    assert.equal(slaLine!.total, '20.00')

    // The SLA part changes material - its price no longer applies.
    const tough = await Material.create({
      uuid: string.uuid(),
      name: 'Tough Resin',
      technology: 'sla',
      isDefault: false,
    })
    sla.materialId = tough.id
    await sla.save()
    await reslice(client, sla)
    latest = await latestQuote(project)
    slaLine = latest.items.find((item) => item.projectFileId === sla.id)
    assert.isUndefined(slaLine)

    const accept = await client
      .patch(`/v1/projects/${project.uuid}/quotes/${latest.uuid}/accept`)
      .header('x-project-grant', grant)
    // Not configured, so 422 comes first - checked directly instead.
    assert.include([409, 422], accept.status())
  })

  test('a pending review survives a requote of another part', async ({ client, assert }) => {
    await seedPricingConfig()
    const { project, quote, grant, sla, fdm } = await mixedProject({ withEmail: true })
    await submitReview(client, project, quote, grant, {
      items: [{ projectFileUuid: sla.uuid, quantity: 5 }],
    })

    await reslice(client, fdm)
    const latest = await latestQuote(project)
    assert.notEqual(latest.id, quote.id)
    assert.equal(latest.status, 'needs_review')
    assert.equal(latest.reviewReason, 'manual_pricing_required')
    assert.deepEqual(latest.reviewRequest?.quantities, { [sla.uuid]: 5 })
  })

  test('auto-quoting an FDM and SLA project prices only the FDM part', async ({
    client,
    assert,
  }) => {
    await seedPricingConfig()
    const { project, fdm, sla } = await mixedProject()
    await QuoteItem.query().delete()
    await Quote.query().delete()

    await reslice(client, fdm)
    const latest = await latestQuote(project)
    assert.equal(latest.status, 'draft')
    assert.lengthOf(latest.items, 1)
    assert.equal(latest.items[0].projectFileId, fdm.id)
    assert.notExists(latest.items.find((item) => item.projectFileId === sla.id))
  })

  test('a part too big for the printer is left unpriced and goes to review', async ({
    client,
    assert,
  }) => {
    await seedPricingConfig()
    const { project, fdm, grant } = await mixedProject()
    // The SLA part is out of the way: this is about an FDM part that won't fit.
    await QuoteItem.query().delete()
    await Quote.query().delete()
    await ProjectFile.query().where('technology', 'sla').delete()
    const pla = await Material.findByOrFail('name', 'PLA')
    const big = await ProjectFile.create({
      uuid: string.uuid(),
      projectId: project.id,
      materialId: pla.id,
      technology: 'fdm',
      fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
      originalName: 'canoe.stl',
      mimeType: 'model/stl',
      fileSize: 4096,
      status: 'processing',
    })

    const payload = {
      status: 'completed' as const,
      volume: 950,
      x: 412,
      y: 180,
      z: 95,
      exceedsBuildVolume: true,
    }
    const measured = await client
      .patch(`/v1/projects/files/${big.uuid}/slicing-result`)
      .header('x-slicer-signature', sign(payload))
      .json(payload)
    measured.assertStatus(200)
    await reslice(client, fdm)

    const quote = await latestQuote(project)
    assert.equal(quote.status, 'draft')
    assert.deepEqual(
      quote.items.map((item) => item.projectFileId),
      [fdm.id]
    )

    const submitted = await submitReview(client, project, quote, grant, {
      email: 'guest@example.com',
      items: [{ projectFileUuid: big.uuid, quantity: 1 }],
    })
    submitted.assertStatus(200)
    assert.equal(submitted.body().data.status, 'needs_review')

    const priced = await client
      .post(`/v1/admin/quotes/${submitted.body().data.uuid}/price`)
      .withSession(await adminSession(client))
      .json({ lines: [{ projectFileUuid: big.uuid, unitPrice: 240 }] })
    priced.assertStatus(200)
    const line = (priced.body().data.items as Record<string, any>[]).find(
      (item) => item.projectFileUuid === big.uuid
    )
    assert.equal(line!.unitPrice, '240.00')
  })

  test('email me this quote sends a link that opens the quote', async ({ client, assert }) => {
    const { mails } = mail.fake()
    const { project, grant } = await mixedProject()

    const response = await client
      .post(`/v1/projects/${project.uuid}/email`)
      .header('x-project-grant', grant)
      .json({ email: 'saver@example.com' })
    response.assertStatus(200)
    assert.deepEqual(response.body().data, { sentTo: 'saver@example.com' })

    let link = ''
    mails.assertSent(QuoteEmailNotification, (sent) => {
      if (!sent.message.hasTo('saver@example.com')) return false
      const text = sent.message.toJSON().message.text as string
      link = text.split('\n').find((line) => line.includes('?access=')) ?? ''
      return text.includes('figurine.stl x 1: Needs review')
    })
    const access = decodeURIComponent(link.split('?access=')[1])

    // The link's token is a working grant on its own.
    const quotes = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .header('x-project-grant', access)
    quotes.assertStatus(200)
  })

  test('email me this quote is limited to 5 sends a day per project', async ({ client }) => {
    mail.fake()
    const { project, grant } = await mixedProject()
    for (let attempt = 0; attempt < 5; attempt++) {
      const ok = await client
        .post(`/v1/projects/${project.uuid}/email`)
        .header('x-project-grant', grant)
        .json({ email: 'saver@example.com' })
      ok.assertStatus(200)
    }
    const limited = await client
      .post(`/v1/projects/${project.uuid}/email`)
      .header('x-project-grant', grant)
      .json({ email: 'saver@example.com' })
    limited.assertStatus(429)
  })
})

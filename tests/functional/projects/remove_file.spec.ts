import { createHmac } from 'node:crypto'
import string from '@adonisjs/core/helpers/string'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Address from '#models/address'
import AuditEvent from '#models/audit_event'
import Material from '#models/material'
import PricingConfig from '#models/pricing_config'
import ProductionTimeConfig from '#models/production_time_config'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import User from '#models/user'
import Vendor from '#models/vendor'
import { issueGrant } from '#services/project_grant_service'
import { activeVendorAttributes } from '#tests/helpers/vendors'
import env from '#start/env'

function sign(payload: Record<string, unknown>) {
  return createHmac('sha256', env.get('SLICER_CALLBACK_SECRET'))
    .update(JSON.stringify(payload))
    .digest('hex')
}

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
}

async function seedCapableVendor() {
  const user = await User.create({
    uuid: string.uuid(),
    email: `v-${string.uuid()}@test.com`,
    password: 'password123',
    role: 'vendor',
  })
  const vendor = await Vendor.create({
    uuid: string.uuid(),
    userId: user.id,
    ...activeVendorAttributes(),
  })
  await vendor
    .related('technologyCapabilities')
    .create({ technology: 'fdm', isPreferred: false, status: 'approved' })
}

/** An anonymous instant-quote project with `count` files, each with its model on the (faked) disk. */
async function createProject(count: number, source: 'instant_quote' | 'manual' = 'instant_quote') {
  const material = await Material.firstOrCreate(
    { name: 'PLA' },
    { uuid: string.uuid(), technology: 'fdm', isDefault: true, trueCostPerGram: '0.02' }
  )
  const project = await Project.create({
    uuid: string.uuid(),
    customerId: null,
    status: 'draft',
    source,
  })

  const files: ProjectFile[] = []
  for (let index = 0; index < count; index++) {
    const fileUuid = string.uuid()
    const fileStorageKey = `projects/${project.uuid}/${fileUuid}.stl`
    await drive.use('s3').put(fileStorageKey, 'solid part')
    files.push(
      await ProjectFile.create({
        uuid: fileUuid,
        projectId: project.id,
        materialId: material.id,
        technology: 'fdm',
        fileStorageKey,
        originalName: `part-${index}.stl`,
        mimeType: 'model/stl',
        fileSize: 1024,
        status: 'pending',
      })
    )
  }

  return { project, files, grant: issueGrant(project) }
}

function reportCompleted(client: any, projectFile: ProjectFile) {
  const payload = {
    status: 'completed' as const,
    gcodeStorageKey: `projects/foo/${projectFile.uuid}.gcode`,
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
  return client
    .patch(`/v1/projects/files/${projectFile.uuid}/slicing-result`)
    .header('x-slicer-signature', sign(payload))
    .json(payload)
}

function reportFailed(client: any, projectFile: ProjectFile) {
  const payload = { status: 'failed' as const, error: 'unsupported geometry' }
  return client
    .patch(`/v1/projects/files/${projectFile.uuid}/slicing-result`)
    .header('x-slicer-signature', sign(payload))
    .json(payload)
}

function removeFile(client: any, projectFile: ProjectFile, grant: string) {
  return client.delete(`/v1/projects/files/${projectFile.uuid}`).header('x-project-grant', grant)
}

/** The latest non-rejected revision, with its items' files. */
async function latestOpenQuote(project: Project) {
  return Quote.query()
    .where('projectId', project.id)
    .whereNot('status', 'rejected')
    .preload('items', (items) => items.preload('projectFile'))
    .orderBy('revision', 'desc')
    .first()
}

async function seedProductionTimeConfig() {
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

/** What the checkout details step leaves on a quote: address, shipping and lead time. */
async function configure(quote: Quote, productionTimeBusinessDays = 5) {
  const address = await Address.create({
    uuid: string.uuid(),
    ownerType: 'customer',
    customerId: null,
    recipientName: 'Jane Doe',
    line1: '123 Main St',
    city: 'Springfield',
    postalCode: '62704',
    country: 'US',
  })
  quote.merge({
    addressId: address.id,
    destinationCountry: 'US',
    shippingMethod: 'ups_2day',
    productionTimeBusinessDays,
  })
  await quote.save()
  return address
}

test.group('Projects | remove a file from an instant quote', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    await limiter.clear()
    await seedPricingConfig()
    await seedProductionTimeConfig()
    await seedCapableVendor()

    return async () => {
      drive.restore()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('reprices without the removed part and keeps the other quantities', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(2)
    await reportCompleted(client, files[0])
    await reportCompleted(client, files[1])

    const quote = await latestOpenQuote(project)
    assert.exists(quote)
    const requantified = await client
      .patch(`/v1/projects/${project.uuid}/quotes/${quote!.uuid}/quantities`)
      .header('x-project-grant', grant)
      .json({ items: [{ projectFileUuid: files[1].uuid, quantity: 4 }] })
    requantified.assertStatus(200)

    const response = await removeFile(client, files[0], grant)

    response.assertStatus(200)
    response.assertBodyContains({
      data: { removedFileUuid: files[0].uuid, projectCancelled: false },
    })

    assert.isNull(await ProjectFile.find(files[0].id))
    assert.isFalse(await drive.use('s3').exists(files[0].fileStorageKey))
    assert.isTrue(await drive.use('s3').exists(files[1].fileStorageKey))

    const latest = await latestOpenQuote(project)
    assert.lengthOf(latest!.items, 1)
    assert.equal(latest!.items[0].projectFile?.uuid, files[1].uuid)
    assert.equal(latest!.items[0].quantity, 4)

    await project.refresh()
    assert.notEqual(project.status, 'cancelled')

    const audit = await AuditEvent.query()
      .where('entityType', 'project_file')
      .where('entityId', files[0].id)
      .first()
    assert.equal(audit?.eventType, 'deleted')
  })

  test('reprices right away even while another file is still slicing', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(2)
    await reportCompleted(client, files[0])
    await reportCompleted(client, files[1])
    // A third part added later, still slicing.
    const extra = await createProject(1)
    const [added] = extra.files
    added.projectId = project.id
    await added.save()

    const response = await removeFile(client, files[0], grant)
    response.assertStatus(200)

    const latest = await latestOpenQuote(project)
    assert.deepEqual(
      latest!.items.map((item) => item.projectFile?.uuid),
      [files[1].uuid]
    )
  })

  test('removing the last file cancels the project and retires its quote', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(1)
    await reportCompleted(client, files[0])
    const quote = await latestOpenQuote(project)

    const response = await removeFile(client, files[0], grant)

    response.assertStatus(200)
    response.assertBodyContains({ data: { projectCancelled: true } })

    await project.refresh()
    assert.equal(project.status, 'cancelled')
    await quote!.refresh()
    assert.equal(quote!.status, 'rejected')
    assert.isNull(await latestOpenQuote(project))

    // The record stays, but the grant no longer reaches the project.
    assert.exists(await Project.find(project.id))
    const quotes = await client
      .get(`/v1/projects/${project.uuid}/quotes`)
      .header('x-project-grant', grant)
    quotes.assertStatus(404)
  })

  test('retires the quote when nothing priceable is left', async ({ client, assert }) => {
    const { project, files, grant } = await createProject(2)
    await reportCompleted(client, files[0])
    await reportFailed(client, files[1])
    const quote = await latestOpenQuote(project)
    assert.exists(quote)

    const response = await removeFile(client, files[0], grant)

    response.assertStatus(200)
    response.assertBodyContains({ data: { projectCancelled: false } })
    await quote!.refresh()
    assert.equal(quote!.status, 'rejected')
    assert.isNull(await latestOpenQuote(project))
  })

  test('removing a part that was never quoted leaves the quote alone', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(1)
    await reportCompleted(client, files[0])
    const before = await latestOpenQuote(project)
    const extra = await createProject(1)
    const [added] = extra.files
    added.projectId = project.id
    await added.save()

    const response = await removeFile(client, added, grant)

    response.assertStatus(200)
    const after = await latestOpenQuote(project)
    assert.equal(after!.id, before!.id)
  })

  test('removing a part still slicing prices the parts that were waiting on it', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(1)
    await reportCompleted(client, files[0])
    const before = await latestOpenQuote(project)
    // Two parts added later: one finishes, the other is still slicing.
    const extra = await createProject(2)
    for (const file of extra.files) {
      file.projectId = project.id
      await file.save()
    }
    const [finished, slicing] = extra.files
    await reportCompleted(client, finished)
    assert.equal((await latestOpenQuote(project))!.id, before!.id)

    const response = await removeFile(client, slicing, grant)

    response.assertStatus(200)
    const after = await latestOpenQuote(project)
    assert.isAbove(after!.revision, before!.revision)
    assert.sameMembers(
      after!.items.map((item) => item.projectFile?.uuid),
      [files[0].uuid, finished.uuid]
    )
  })

  test('removing the only part still slicing prices a project that had no quote yet', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(2)
    await reportCompleted(client, files[0])
    assert.isNull(await latestOpenQuote(project))

    const response = await removeFile(client, files[1], grant)

    response.assertStatus(200)
    const quote = await latestOpenQuote(project)
    assert.deepEqual(
      quote!.items.map((item) => item.projectFile?.uuid),
      [files[0].uuid]
    )
  })

  test('refuses once the quote has been accepted', async ({ client, assert }) => {
    const { project, files, grant } = await createProject(1)
    await reportCompleted(client, files[0])
    const quote = await latestOpenQuote(project)
    quote!.status = 'accepted'
    await quote!.save()

    const response = await removeFile(client, files[0], grant)

    response.assertStatus(409)
    assert.exists(await ProjectFile.find(files[0].id))
  })

  test('404s without a grant for the project', async ({ client, assert }) => {
    const { files } = await createProject(1)
    const other = await createProject(1)

    const response = await removeFile(client, files[0], other.grant)

    response.assertStatus(404)
    assert.exists(await ProjectFile.find(files[0].id))
  })

  test('refuses files on a manufacturer’s custom project', async ({ client }) => {
    const { files, grant } = await createProject(1, 'manual')

    const response = await removeFile(client, files[0], grant)

    response.assertStatus(409)
  })
  test('keeps the shipping address, method and lead time, with totals worked out again', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(2)
    await reportCompleted(client, files[0])
    await reportCompleted(client, files[1])
    const address = await configure((await latestOpenQuote(project))!)

    const response = await removeFile(client, files[0], grant)
    response.assertStatus(200)

    const latest = (await latestOpenQuote(project))!
    assert.equal(latest.status, 'draft')
    assert.equal(latest.addressId, address.id)
    assert.equal(latest.destinationCountry, 'US')
    assert.equal(latest.shippingMethod, 'ups_2day')
    assert.equal(latest.productionTimeBusinessDays, 5)
    assert.isNotNull(latest.shippingFeeAmount)
    // The fake tax calculator charges a flat 8%, so tax is no longer zero.
    assert.isAbove(Number(latest.tax), 0)
    assert.equal(
      Number(latest.total),
      Number(
        (
          Number(latest.subtotal) +
          Number(latest.shippingFeeAmount) +
          Number(latest.productionTimeFeeAmount) +
          Number(latest.tax)
        ).toFixed(2)
      )
    )
  })

  test('drops the shipping selection when the lead time no longer fits', async ({
    client,
    assert,
  }) => {
    const { project, files, grant } = await createProject(2)
    await reportCompleted(client, files[0])
    await reportCompleted(client, files[1])
    await configure((await latestOpenQuote(project))!, 1)
    // The part that stays takes three days to print: one business day won't do.
    await ProjectFile.query()
      .where('id', files[1].id)
      .update({ printTimeEstimatedSeconds: 3 * 86400 })

    const response = await removeFile(client, files[0], grant)
    response.assertStatus(200)

    const latest = (await latestOpenQuote(project))!
    assert.isNull(latest.addressId)
    assert.isNull(latest.shippingMethod)
    assert.equal(latest.tax, '0.00')
  })
})

import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import string from '@adonisjs/core/helpers/string'
import { DateTime } from 'luxon'
import AuditEvent from '#models/audit_event'
import Customer from '#models/customer'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import OrderRoutingConfig from '#models/order_routing_config'
import PricingConfig from '#models/pricing_config'
import ProductionTimeConfig from '#models/production_time_config'
import ServiceableCountry from '#models/serviceable_country'
import { createMaterial } from '#tests/helpers/payouts'
import { expectStatus, signupAs } from '#tests/helpers/vendors'

const VALUES = {
  modelMaterialRatePerGram: 0.15,
  supportMaterialRatePerGram: 0.3,
  machineRatePerHour: 2,
  failureBufferMultiplier: 1.1,
  fixedLineItemCharge: 7.5,
  bulkFloorSmallMultiplier: 7,
  bulkFloorLargeMultiplier: 3.25,
  bulkFloorBreakGrams: 75,
  bulkFloorSigmoidWidthGrams: 15,
  quantityDecayConstant: 18,
  oversizeThresholdMm: 325,
  oversizeMultiplier: 1.3,
}

/** The live version 1, as the seeder makes it. */
async function seedActivePricing() {
  const config = await PricingConfig.create({
    technology: 'fdm',
    name: 'FDM default pricing',
    version: 1,
    isActive: true,
    activatedAt: DateTime.now(),
  })
  await config
    .related('fdmValues')
    .create(Object.fromEntries(Object.entries(VALUES).map(([k, v]) => [k, v.toFixed(6)])) as any)
  return config
}

async function activeVersions(technology = 'fdm') {
  const rows = await PricingConfig.query().where('technology', technology).where('isActive', true)
  return rows.map((row) => row.version)
}

test.group('Admin | runtime configuration', (group) => {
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

  test('non-admins get 403', async ({ client }) => {
    const customer = await signupAs(client, 'customer')
    for (const [method, path] of [
      ['get', '/v1/admin/pricing-configs'],
      ['post', '/v1/admin/pricing-configs/fdm'],
      ['post', '/v1/admin/pricing-configs/fdm/1/activate'],
      ['get', '/v1/admin/production-time-configs'],
      ['get', '/v1/admin/order-routing-configs'],
      ['get', '/v1/admin/materials'],
      ['patch', '/v1/admin/serviceable-countries/US'],
    ] as const) {
      await expectStatus((client as any)[method](path).withSession(customer.session), 403)
    }
  })

  test('pricing: draft, edit, preview, activate, freeze, roll back', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    await seedActivePricing()
    const material = await createMaterial('PLA')
    material.trueCostPerGram = '0.020000'
    await material.save()

    // Draft version 2: not live, editable.
    const created = await expectStatus(
      client
        .post('/v1/admin/pricing-configs/fdm')
        .json({ name: 'Cheaper machine time', values: { ...VALUES, machineRatePerHour: 1 } })
        .withSession(admin.session),
      201
    )
    const draft = (created.body() as any).data
    assert.equal(draft.version, 2)
    assert.isFalse(draft.isActive)
    assert.isTrue(draft.editable)
    assert.deepEqual(await activeVersions(), [1])

    // Edit the draft.
    const edited = await expectStatus(
      client
        .patch('/v1/admin/pricing-configs/fdm/2')
        .json({ notes: 'Testing', values: { ...VALUES, machineRatePerHour: 1.5 } })
        .withSession(admin.session),
      200
    )
    assert.equal(Number((edited.body() as any).data.values.machineRatePerHour), 1.5)

    // Preview a part: both prices, and nothing changes.
    const preview = await expectStatus(
      client
        .post('/v1/admin/pricing-configs/fdm/2/preview')
        .json({
          part: {
            quantity: 1,
            modelGrams: 50,
            supportGrams: 5,
            printHours: 4,
            xMm: 50,
            yMm: 50,
            zMm: 50,
            materialUuid: material.uuid,
          },
        })
        .withSession(admin.session),
      200
    )
    const result = (preview.body() as any).data
    assert.equal(result.activeVersion, 1)
    assert.equal(result.draftVersion, 2)
    assert.isNumber(result.lines[0].current)
    assert.isNumber(result.lines[0].draft)
    // 4 h at $1.50 instead of $2.00 is cheaper.
    assert.isBelow(result.lines[0].draft, result.lines[0].current)
    assert.deepEqual(await activeVersions(), [1])

    // Activate: exactly one active, and the audit trail records it.
    const activated = await expectStatus(
      client.post('/v1/admin/pricing-configs/fdm/2/activate').withSession(admin.session),
      200
    )
    assert.isTrue((activated.body() as any).data.isActive)
    assert.isFalse((activated.body() as any).data.editable)
    assert.deepEqual(await activeVersions(), [2])
    const event = await AuditEvent.query()
      .where('entityType', 'pricing_config')
      .whereRaw(`payload like '%activated%'`)
      .firstOrFail()
    assert.equal(event.payload.previousVersion, 1)

    // Live versions are frozen - the old one and the new one.
    await expectStatus(
      client
        .patch('/v1/admin/pricing-configs/fdm/2')
        .json({ name: 'x' })
        .withSession(admin.session),
      409
    )
    await expectStatus(
      client
        .patch('/v1/admin/pricing-configs/fdm/1')
        .json({ name: 'x' })
        .withSession(admin.session),
      409
    )
    await expectStatus(
      client.post('/v1/admin/pricing-configs/fdm/2/activate').withSession(admin.session),
      409
    )

    // Rolling back is activating version 1 again.
    await expectStatus(
      client.post('/v1/admin/pricing-configs/fdm/1/activate').withSession(admin.session),
      200
    )
    assert.deepEqual(await activeVersions(), [1])

    const list = await expectStatus(
      client.get('/v1/admin/pricing-configs').qs({ technology: 'fdm' }).withSession(admin.session),
      200
    )
    assert.deepEqual(
      (list.body() as any).data.map((c: any) => c.version),
      [2, 1]
    )
  })

  test('pricing: preview a real quote line by line', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    await seedActivePricing()
    const material = await createMaterial('PLA')
    material.trueCostPerGram = '0.020000'
    await material.save()

    const customerUser = await signupAs(client, 'customer')
    const customer = await Customer.findByOrFail('userId', customerUser.user.id)
    const project = await Project.create({
      uuid: string.uuid(),
      customerId: customer.id,
      status: 'draft',
    })
    const quote = await Quote.create({
      uuid: string.uuid(),
      projectId: project.id,
      revision: 1,
      subtotal: '0.00',
      tax: '0.00',
      total: '0.00',
      status: 'draft',
      generatedBy: 'system',
    })
    const sliced = await ProjectFile.create({
      uuid: string.uuid(),
      projectId: project.id,
      fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
      originalName: 'bracket.stl',
      mimeType: 'model/stl',
      fileSize: 1024,
      status: 'completed',
      technology: 'fdm',
      materialId: material.id,
      modelMaterialGrams: 40,
      supportMaterialGrams: 4,
      printTimeEstimatedSeconds: 3 * 3600,
      x: 60,
      y: 40,
      z: 20,
    })
    const unsliced = await ProjectFile.create({
      uuid: string.uuid(),
      projectId: project.id,
      fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
      originalName: 'pending.stl',
      mimeType: 'model/stl',
      fileSize: 1024,
      status: 'pending',
      technology: 'fdm',
      materialId: material.id,
    })
    for (const file of [sliced, unsliced]) {
      await quote.related('items').create({
        projectFileId: file.id,
        itemType: 'printing',
        description: file.originalName,
        quantity: 2,
        unitPrice: '0.00',
        total: '0.00',
      })
    }

    await expectStatus(
      client
        .post('/v1/admin/pricing-configs/fdm')
        .json({ name: 'Higher fixed charge', values: { ...VALUES, fixedLineItemCharge: 10 } })
        .withSession(admin.session),
      201
    )
    const response = await expectStatus(
      client
        .post('/v1/admin/pricing-configs/fdm/2/preview')
        .json({ quoteUuid: quote.uuid })
        .withSession(admin.session),
      200
    )
    const { lines, totals } = (response.body() as any).data
    const bracket = lines.find((l: any) => l.label === 'bracket.stl')
    // $2.50 more fixed charge per line, before any oversize multiplier (not oversize here).
    assert.closeTo(bracket.draft - bracket.current, 2.5, 0.01)
    const pending = lines.find((l: any) => l.label === 'pending.stl')
    assert.isNull(pending.draft)
    assert.include(pending.error, 'slicing must be completed')
    assert.isNull(totals.draft, "no total when a line can't be priced")

    await expectStatus(
      client
        .post('/v1/admin/pricing-configs/fdm/2/preview')
        .json({ quoteUuid: string.uuid() })
        .withSession(admin.session),
      404
    )
  })

  test('pricing: values the calculator would refuse are 422 and save nothing', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    await seedActivePricing()

    await expectStatus(
      client
        .post('/v1/admin/pricing-configs/fdm')
        .json({ name: 'Broken', values: { ...VALUES, failureBufferMultiplier: 0 } })
        .withSession(admin.session),
      422
    )
    const fdmVersions = await PricingConfig.query().where('technology', 'fdm')
    assert.equal(fdmVersions.length, 1)

    // No calculator for SLA yet.
    await expectStatus(
      client
        .post('/v1/admin/pricing-configs/sla')
        .json({ name: 'SLA', values: VALUES })
        .withSession(admin.session),
      422
    )
    await expectStatus(
      client.post('/v1/admin/pricing-configs/fdm/9/activate').withSession(admin.session),
      404
    )
  })

  test('production time: tiers must include the standard one; fees per tier; activate', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')

    await expectStatus(
      client
        .post('/v1/admin/production-time-configs')
        .json({
          name: 'Bad',
          standardBusinessDays: 7,
          baseFee: 10,
          growthRate: 1.5,
          tierBusinessDays: [5, 3],
        })
        .withSession(admin.session),
      422
    )
    const productionTimeVersions = await ProductionTimeConfig.all()
    assert.equal(productionTimeVersions.length, 0)

    const created = await expectStatus(
      client
        .post('/v1/admin/production-time-configs')
        .json({
          name: 'Rush',
          standardBusinessDays: 7,
          baseFee: 10,
          growthRate: 1.5,
          tierBusinessDays: [7, 5, 3],
        })
        .withSession(admin.session),
      201
    )
    const data = (created.body() as any).data
    assert.equal(data.version, 1)
    assert.deepEqual(data.tierBusinessDays, [7, 5, 3])
    assert.deepEqual(
      data.tierFees.map((t: any) => t.businessDays),
      [7, 5, 3]
    )
    assert.equal(data.tierFees[0].fee, 0)
    assert.isAbove(data.tierFees[2].fee, data.tierFees[1].fee)

    await expectStatus(
      client.post('/v1/admin/production-time-configs/1/activate').withSession(admin.session),
      200
    )
    await expectStatus(
      client
        .patch('/v1/admin/production-time-configs/1')
        .json({ baseFee: 20 })
        .withSession(admin.session),
      409
    )
    assert.lengthOf(await ProductionTimeConfig.query().where('isActive', true), 1)
  })

  test('order routing: draft and activate', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    for (const hours of [24, 12]) {
      await expectStatus(
        client
          .post('/v1/admin/order-routing-configs')
          .json({ name: `${hours}h window`, preferredWindowHours: hours })
          .withSession(admin.session),
        201
      )
    }
    await expectStatus(
      client.post('/v1/admin/order-routing-configs/1/activate').withSession(admin.session),
      200
    )
    await expectStatus(
      client.post('/v1/admin/order-routing-configs/2/activate').withSession(admin.session),
      200
    )
    const active = await OrderRoutingConfig.query().where('isActive', true)
    assert.deepEqual(
      active.map((c) => c.preferredWindowHours),
      [12]
    )
  })

  test('materials: create, internal fields stay admin-only, defaults move', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')

    const first = await expectStatus(
      client
        .post('/v1/admin/materials')
        .json({
          name: 'Standard resin',
          technology: 'sla',
          trueCostPerGram: 0.05,
          color: { name: 'Grey', hex: '#808080' },
        })
        .withSession(admin.session),
      201
    )
    const resin = (first.body() as any).data
    assert.isTrue(resin.isDefault, "a technology's first material is its default")
    assert.equal(Number(resin.trueCostPerGram), 0.05)

    const second = await expectStatus(
      client
        .post('/v1/admin/materials')
        .json({ name: 'Tough resin', technology: 'sla', color: { name: 'Black' } })
        .withSession(admin.session),
      201
    )
    const tough = (second.body() as any).data
    assert.isFalse(tough.isDefault)

    await expectStatus(
      client
        .patch(`/v1/admin/materials/${tough.uuid}`)
        .json({ isDefault: true })
        .withSession(admin.session),
      200
    )
    const listResponse = await expectStatus(
      client.get('/v1/admin/materials').withSession(admin.session),
      200
    )
    const list = listResponse.body() as any
    const defaults = list.data.filter((m: any) => m.technology === 'sla' && m.isDefault)
    assert.deepEqual(
      defaults.map((m: any) => m.name),
      ['Tough resin']
    )

    // Colors: duplicate names refused, the default moves.
    await expectStatus(
      client
        .post(`/v1/admin/materials/${resin.uuid}/colors`)
        .json({ name: 'Grey' })
        .withSession(admin.session),
      422
    )
    const withWhite = await expectStatus(
      client
        .post(`/v1/admin/materials/${resin.uuid}/colors`)
        .json({ name: 'White', hex: '#ffffff' })
        .withSession(admin.session),
      201
    )
    const white = (withWhite.body() as any).data.colors.find((c: any) => c.name === 'White')
    const moved = await expectStatus(
      client
        .patch(`/v1/admin/material-colors/${white.uuid}`)
        .json({ isDefault: true })
        .withSession(admin.session),
      200
    )
    assert.deepEqual(
      (moved.body() as any).data.colors.filter((c: any) => c.isDefault).map((c: any) => c.name),
      ['White']
    )

    // The public catalog never shows internal costs.
    const catalogResponse = await expectStatus(client.get('/v1/materials'), 200)
    const catalog = catalogResponse.body() as any
    const sla = catalog.data.find((g: any) => g.technology === 'sla')
    assert.notProperty(sla.materials[0], 'trueCostPerGram')

    await expectStatus(
      client
        .patch(`/v1/admin/materials/${resin.uuid}`)
        .json({ isDefault: false } as any)
        .withSession(admin.session),
      422
    )
  })

  test('materials: making one default repairs a technology with several defaults', async ({
    client,
    assert,
  }) => {
    const admin = await signupAs(client, 'admin')
    const pla = await createMaterial('PLA')
    const petg = await createMaterial('PETG')
    pla.isDefault = true
    petg.isDefault = true
    await pla.save()
    await petg.save()

    await expectStatus(
      client
        .patch(`/v1/admin/materials/${petg.uuid}`)
        .json({ isDefault: true })
        .withSession(admin.session),
      200
    )
    await pla.refresh()
    await petg.refresh()
    assert.isFalse(pla.isDefault)
    assert.isTrue(petg.isDefault)
  })

  test('shipping countries: add, turn off, turn back on', async ({ client, assert }) => {
    const admin = await signupAs(client, 'admin')
    await ServiceableCountry.create({
      countryCode: 'US',
      countryName: 'United States',
      isActive: true,
    })

    await expectStatus(
      client
        .post('/v1/admin/serviceable-countries')
        .json({ countryCode: 'ca', countryName: 'Canada', isActive: true })
        .withSession(admin.session),
      201
    )
    await expectStatus(
      client
        .post('/v1/admin/serviceable-countries')
        .json({ countryCode: 'CA', countryName: 'Canada', isActive: true })
        .withSession(admin.session),
      422
    )
    await expectStatus(
      client
        .patch('/v1/admin/serviceable-countries/us')
        .json({ isActive: false })
        .withSession(admin.session),
      200
    )
    const pubResponse = await expectStatus(client.get('/v1/serviceable-countries'), 200)
    const pub = pubResponse.body() as any
    assert.deepEqual(
      pub.data.map((c: any) => c.countryCode),
      ['CA']
    )
    const allResponse = await expectStatus(
      client.get('/v1/admin/serviceable-countries').withSession(admin.session),
      200
    )
    const all = allResponse.body() as any
    assert.lengthOf(all.data, 2)
  })
})

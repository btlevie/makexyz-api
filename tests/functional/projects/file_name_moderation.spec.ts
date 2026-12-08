import { readFile } from 'node:fs/promises'
import string from '@adonisjs/core/helpers/string'
import app from '@adonisjs/core/services/app'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import Customer from '#models/customer'
import Material from '#models/material'
import MaterialColor from '#models/material_color'
import ModerationCase from '#models/moderation_case'
import ModerationEvaluation from '#models/moderation_evaluation'
import PricingConfig from '#models/pricing_config'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import User from '#models/user'
import Vendor from '#models/vendor'
import VendorTechnologyCapability from '#models/vendor_technology_capability'
import type { FdmPricingResult } from '#services/fdm_pricing_calculator'
import { checkInstantQuoteFileName, fileNameText } from '#services/file_name_moderation_service'
import { clearRuleConfigCache } from '#services/moderation/rule_registry'
import { persistQuote } from '#services/quote_generation_service'
import { activeVendorAttributes, signupAs } from '#tests/helpers/vendors'

const cubeStlPath = app.makePath('tests/fixtures/cube.stl')

/** Enough of an FdmPricingResult for persistQuote (same shape as quote_split.spec.ts). */
function pricingResult(config: PricingConfig, price: number): FdmPricingResult {
  return {
    quantity: 1,
    slicerInputs: {
      modelGrams: 10,
      supportGrams: 0,
      supportBaseGrams: null,
      supportInterfaceGrams: null,
      otherProcessGrams: null,
      totalFilamentGrams: null,
      printHours: 1,
      trueFilamentCostPerGram: 0.02,
      dimensionsMm: { x: 10, y: 10, z: 10 },
    },
    pricingConfiguration: { id: config.id, version: config.version },
    calculation: {
      modelCharge: price,
      supportCharge: 0,
      machineCharge: 0,
      preBufferVariablePrice: price,
      failureBufferMultiplier: 1,
      variablePrice: price,
      trueModelMaterialCost: null,
      bulkFloorMultiplier: null,
      bulkFloorPrice: null,
      quantityDecayFactor: null,
      bulkUnitPrice: null,
      bulkFloorExceedsVariablePrice: null,
      partsPrice: price,
      fixedLineItemCharge: 0,
      linePriceBeforeOversize: price,
      maxDimensionMm: 10,
      isOversize: false,
      oversizeMultiplier: 1,
      finalPrice: price,
      finalPriceRounded: price,
    },
  }
}

async function pricingConfig() {
  return PricingConfig.create({ technology: 'fdm', name: 'Test FDM', version: 1, isActive: true })
}

/** An active vendor able to make FDM, so an unflagged FDM quote is fulfillable. */
async function fdmVendor() {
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
  await VendorTechnologyCapability.create({
    vendorId: vendor.id,
    technology: 'fdm',
    status: 'approved',
    isPreferred: false,
  })
}

async function fileNamed(project: Project, originalName: string) {
  const file = await ProjectFile.create({
    uuid: string.uuid(),
    projectId: project.id,
    technology: 'fdm',
    fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
    originalName,
    mimeType: 'model/stl',
    fileSize: 1024,
    status: 'completed',
  })
  await checkInstantQuoteFileName(file, project)
  await file.refresh()
  return file
}

async function newProject() {
  const customer = await Customer.create({ uuid: string.uuid() })
  return Project.create({ uuid: string.uuid(), customerId: customer.id, status: 'draft' })
}

test.group('Instant quotes | prohibited file names', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    drive.fake('s3')
    clearRuleConfigCache()
    await limiter.clear()
    const pla = await Material.firstOrCreate(
      { name: 'PLA' },
      { uuid: string.uuid(), technology: 'fdm', isDefault: true, trueCostPerGram: '0.02' }
    )
    await MaterialColor.firstOrCreate(
      { materialId: pla.id, name: 'Black' },
      { uuid: string.uuid(), hex: null, isDefault: true }
    )
    return async () => {
      drive.restore()
      clearRuleConfigCache()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('file names are read as words', ({ assert }) => {
    assert.equal(fileNameText('Auto_Sear-v2.final.STL'), 'Auto Sear v2 final')
    assert.equal(fileNameText('C:\\models\\glock.switch.3mf'), 'glock switch')
  })

  test('an upload named for a prohibited item is accepted but flagged, with a case', async ({
    client,
    assert,
  }) => {
    const stl = await readFile(cubeStlPath)
    const response = await client
      .post('/v1/projects/files')
      .file('files[0]', stl, { filename: 'auto_sear_v2.stl', contentType: 'model/stl' })
    response.assertStatus(200)

    const file = await ProjectFile.findByOrFail('originalName', 'auto_sear_v2.stl')
    assert.equal(file.moderationFlag, 'prohibited_item_suspected')
    const moderationCase = await ModerationCase.query()
      .where('subjectType', 'project_file')
      .where('subjectId', file.id)
      .firstOrFail()
    assert.equal(moderationCase.source, 'prohibited_item')
    assert.equal((moderationCase.details as any).fileName, 'auto_sear_v2.stl')
    assert.isNotNull(
      await ModerationEvaluation.query()
        .where('subjectType', 'project_file')
        .where('subjectId', file.id)
        .first()
    )
  })

  test('ordinary and merely ambiguous part names are not flagged', async ({ client, assert }) => {
    const stl = await readFile(cubeStlPath)
    for (const filename of ['cube.stl', 'picture_frame.stl', 'slide_bracket.stl']) {
      const response = await client
        .post('/v1/projects/files')
        .file('files[0]', stl, { filename, contentType: 'model/stl' })
      response.assertStatus(200)
    }
    assert.lengthOf(await ProjectFile.query().whereNotNull('moderationFlag'), 0)
    assert.lengthOf(await ModerationCase.query().where('subjectType', 'project_file'), 0)
  })

  test('a quote with a flagged file is held for review instead of priced for checkout', async ({
    assert,
  }) => {
    const config = await pricingConfig()
    await fdmVendor()
    const project = await newProject()
    const clean = await fileNamed(project, 'bracket.stl')
    const flagged = await fileNamed(project, 'glock switch.stl')
    assert.equal(flagged.moderationFlag, 'prohibited_item_suspected')

    const quote = await persistQuote(project, [
      { projectFile: clean, result: pricingResult(config, 20) },
      { projectFile: flagged, result: pricingResult(config, 30) },
    ])
    assert.equal(quote.status, 'needs_review')
    assert.equal(quote.reviewReason, 'prohibited_item_suspected')

    // Without the flagged file, the same project quotes normally.
    const other = await newProject()
    const fine = await fileNamed(other, 'bracket.stl')
    const normal = await persistQuote(other, [
      { projectFile: fine, result: pricingResult(config, 20) },
    ])
    assert.equal(normal.status, 'draft')
  })

  test("a moderator's approval releases the quote; a block keeps it held", async ({
    client,
    assert,
  }) => {
    const config = await pricingConfig()
    await fdmVendor()
    const { session: adminSession } = await signupAs(client, 'admin')

    const cleared = await newProject()
    const clearedFile = await fileNamed(cleared, 'solvent_trap_adapter.stl')
    const heldQuote = await persistQuote(cleared, [
      { projectFile: clearedFile, result: pricingResult(config, 25) },
    ])
    assert.equal(heldQuote.status, 'needs_review')
    const approveCase = await ModerationCase.query()
      .where('subjectType', 'project_file')
      .where('subjectId', clearedFile.id)
      .firstOrFail()
    const approved = await client
      .post(`/v1/admin/moderation/cases/${approveCase.uuid}/approve`)
      .withSession(adminSession)
      .json({ note: 'A plumbing part, not a firearm accessory' })
    approved.assertStatus(200)
    await clearedFile.refresh()
    await heldQuote.refresh()
    assert.isNull(clearedFile.moderationFlag)
    assert.equal(heldQuote.status, 'draft')
    assert.isNull(heldQuote.reviewReason)

    const blocked = await newProject()
    const blockedFile = await fileNamed(blocked, 'auto sear.stl')
    const stillHeld = await persistQuote(blocked, [
      { projectFile: blockedFile, result: pricingResult(config, 25) },
    ])
    const blockCase = await ModerationCase.query()
      .where('subjectType', 'project_file')
      .where('subjectId', blockedFile.id)
      .firstOrFail()
    const detail = await client
      .get(`/v1/admin/moderation/cases/${blockCase.uuid}`)
      .withSession(adminSession)
    detail.assertStatus(200)
    const block = await client
      .post(`/v1/admin/moderation/cases/${blockCase.uuid}/block`)
      .withSession(adminSession)
      .json({})
    block.assertStatus(200)
    await blockedFile.refresh()
    await stillHeld.refresh()
    assert.equal(blockedFile.moderationFlag, 'prohibited_item_suspected')
    assert.equal(stillHeld.status, 'needs_review')
    const accepted = await Quote.query().where('projectId', blocked.id).where('status', 'accepted')
    assert.lengthOf(accepted, 0)
  })
})

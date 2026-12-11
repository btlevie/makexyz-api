import { createHmac } from 'node:crypto'
import string from '@adonisjs/core/helpers/string'
import drive from '@adonisjs/drive/services/main'
import limiter from '@adonisjs/limiter/services/main'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import Material from '#models/material'
import MaterialColor from '#models/material_color'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import { issueGrant } from '#services/project_grant_service'
import { needsPreview } from '#services/sqs_service'
import env from '#start/env'

function sign(payload: Record<string, unknown>) {
  return createHmac('sha256', env.get('SLICER_CALLBACK_SECRET'))
    .update(JSON.stringify(payload))
    .digest('hex')
}

async function instantQuoteFile(extension: 'stl' | 'step', attributes: Partial<ProjectFile> = {}) {
  const material = await Material.firstOrCreate(
    { name: 'PLA' },
    { uuid: string.uuid(), technology: 'fdm', isDefault: true, trueCostPerGram: '0.02' }
  )
  await MaterialColor.firstOrCreate(
    { materialId: material.id, name: 'Black' },
    { uuid: string.uuid(), hex: null, isDefault: true }
  )
  const resin = await Material.firstOrCreate(
    { name: 'Standard Resin' },
    { uuid: string.uuid(), technology: 'sla', isDefault: true }
  )
  await MaterialColor.firstOrCreate(
    { materialId: resin.id, name: 'Clear' },
    { uuid: string.uuid(), hex: null, isDefault: true }
  )
  const project = await Project.create({
    uuid: string.uuid(),
    customerId: null,
    status: 'draft',
    source: 'instant_quote',
  })
  const uuid = string.uuid()
  const projectFile = await ProjectFile.create({
    uuid,
    projectId: project.id,
    materialId: material.id,
    technology: 'fdm',
    fileStorageKey: `projects/${project.uuid}/${uuid}.${extension}`,
    originalName: `bracket.${extension}`,
    mimeType: 'application/octet-stream',
    fileSize: 2048,
    status: 'pending',
    ...attributes,
  })
  return { project, projectFile, grant: issueGrant(project) }
}

function completed(extra: Record<string, unknown> = {}) {
  return {
    status: 'completed' as const,
    gcodeStorageKey: 'projects/foo/bar.gcode',
    volume: 12.5,
    x: 10,
    y: 20,
    z: 30,
    ...extra,
  }
}

test.group('Projects | file preview', (group) => {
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

  test('only the first slice of a non-STL upload asks for a preview', async ({ assert }) => {
    const { projectFile: step } = await instantQuoteFile('step')
    assert.isTrue(needsPreview(step))

    step.previewStorageKey = 'projects/p/part_preview.stl'
    assert.isFalse(needsPreview(step))

    const { projectFile: stl } = await instantQuoteFile('stl')
    assert.isFalse(needsPreview(stl))
  })

  test('the slicing callback stores the preview key, and a re-slice keeps it', async ({
    client,
    assert,
  }) => {
    const { projectFile } = await instantQuoteFile('step')
    const first = completed({ previewStorageKey: 'projects/p/part_preview.stl' })
    const response = await client
      .patch(`/v1/projects/files/${projectFile.uuid}/slicing-result`)
      .header('x-slicer-signature', sign(first))
      .json(first)
    response.assertStatus(200)
    await projectFile.refresh()
    assert.equal(projectFile.previewStorageKey, 'projects/p/part_preview.stl')

    const reslice = completed()
    const again = await client
      .patch(`/v1/projects/files/${projectFile.uuid}/slicing-result`)
      .header('x-slicer-signature', sign(reslice))
      .json(reslice)
    again.assertStatus(200)
    await projectFile.refresh()
    assert.equal(projectFile.previewStorageKey, 'projects/p/part_preview.stl')
  })

  test('a technology change keeps the preview and its file', async ({ client, assert }) => {
    const previewKey = 'projects/p/part_preview.stl'
    await drive.use('s3').put(previewKey, 'solid part')
    const { projectFile, grant } = await instantQuoteFile('step', {
      status: 'completed',
      previewStorageKey: previewKey,
      volume: 12.5,
      x: 10,
      y: 20,
      z: 30,
    })

    const response = await client
      .patch(`/v1/projects/files/${projectFile.uuid}/technology`)
      .header('x-project-grant', grant)
      .json({ technology: 'sla' })
    response.assertStatus(200)

    await projectFile.refresh()
    assert.equal(projectFile.technology, 'sla')
    assert.equal(projectFile.previewStorageKey, previewKey)
    assert.isFalse(needsPreview(projectFile))
    assert.isTrue(await drive.use('s3').exists(previewKey))
  })

  test('signs a link to the stored preview', async ({ client, assert }) => {
    const { projectFile, grant } = await instantQuoteFile('step', {
      previewStorageKey: 'projects/p/part_preview.stl',
    })

    const response = await client
      .get(`/v1/projects/files/${projectFile.uuid}/preview`)
      .header('x-project-grant', grant)
    response.assertStatus(200)
    assert.include(response.body().data.url, 'part_preview.stl')
    assert.equal(response.body().data.expiresInSeconds, 600)

    const shown = await client
      .get(`/v1/projects/files/${projectFile.uuid}`)
      .header('x-project-grant', grant)
    assert.isTrue((shown.body() as any).data.hasPreview)
  })

  test('an STL upload is its own preview', async ({ client, assert }) => {
    const { projectFile, grant } = await instantQuoteFile('stl')

    const response = await client
      .get(`/v1/projects/files/${projectFile.uuid}/preview`)
      .header('x-project-grant', grant)
    response.assertStatus(200)
    assert.include(response.body().data.url, `${projectFile.uuid}.stl`)
  })

  test('a non-STL part with no preview yet is a 404', async ({ client, assert }) => {
    const { projectFile, grant } = await instantQuoteFile('step')

    const response = await client
      .get(`/v1/projects/files/${projectFile.uuid}/preview`)
      .header('x-project-grant', grant)
    response.assertStatus(404)

    const shown = await client
      .get(`/v1/projects/files/${projectFile.uuid}`)
      .header('x-project-grant', grant)
    assert.isFalse((shown.body() as any).data.hasPreview)
  })

  test("another project's grant can't get a link", async ({ client }) => {
    const { projectFile } = await instantQuoteFile('stl')
    const { grant: otherGrant } = await instantQuoteFile('stl')

    const response = await client
      .get(`/v1/projects/files/${projectFile.uuid}/preview`)
      .header('x-project-grant', otherGrant)
    response.assertStatus(404)
  })
})

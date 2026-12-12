import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import CheckoutSession from '#models/checkout_session'
import type Customer from '#models/customer'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import { dualUser } from '#tests/helpers/identity'

/** An instant-quote project with one FDM file, locked by an active checkout. */
async function lockedProject(customer: Customer) {
  const project = await Project.create({
    uuid: string.uuid(),
    customerId: customer.id,
    status: 'draft',
  })
  const projectFile = await ProjectFile.create({
    uuid: string.uuid(),
    projectId: project.id,
    fileStorageKey: `projects/${project.uuid}/${string.uuid()}.stl`,
    originalName: 'part.stl',
    mimeType: 'model/stl',
    fileSize: 1024,
    status: 'completed',
    technology: 'fdm',
  })
  await CheckoutSession.create({ uuid: string.uuid(), projectId: project.id, status: 'active' })
  return { project, projectFile }
}

/**
 * Vendor powers never apply to a user's own project: in the customer role
 * they're a plain customer, and in the vendor role their own project is out
 * of reach (project_grant_service.ts#canReachProject).
 */
test.group('Identity | vendor powers while buying', (group) => {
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

  test('in the customer role, a vendor cannot override the lock on their own project', async ({
    client,
    assert,
  }) => {
    const dual = await dualUser(client)
    const { projectFile } = await lockedProject(dual.customer)

    const response = await client
      .patch(`/v1/projects/files/${projectFile.uuid}/technology`)
      .withSession(dual.customerSession)
      .json({ technology: 'sla' })

    response.assertStatus(409)
    await projectFile.refresh()
    assert.equal(projectFile.technology, 'fdm')
  })

  test('in the vendor role, their own project is out of reach', async ({ client, assert }) => {
    const dual = await dualUser(client)
    const { project, projectFile } = await lockedProject(dual.customer)

    const patched = await client
      .patch(`/v1/projects/files/${projectFile.uuid}/technology`)
      .withSession(dual.vendorSession)
      .json({ technology: 'sla' })
    patched.assertStatus(404)

    const shown = await client
      .get(`/v1/projects/${project.uuid}/files`)
      .withSession(dual.vendorSession)
    shown.assertStatus(404)

    await projectFile.refresh()
    assert.equal(projectFile.technology, 'fdm')
  })
})

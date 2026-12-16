import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import Order from '#models/order'
import Project from '#models/project'
import VendorService from '#models/vendor_service'
import VendorTechnologyCapability from '#models/vendor_technology_capability'
import { manualProject } from '#tests/helpers/manual_quotes'
import { verifiedCustomer } from '#tests/helpers/messaging'
import { expectStatus } from '#tests/helpers/vendors'

/**
 * Instant-quote projects are printing work: only vendors with an approved
 * printing technology reach them (project_grant_service.ts#canReachAnyProject).
 * A vendor offering only services (design, scanning, CNC) works on its own
 * manual projects.
 */
test.group('Identity | vendor project access', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    await limiter.clear()
    return async () => {
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('a service-only vendor reaches its own manual project but no instant-quote project', async ({
    client,
  }) => {
    const { vendor, project: manual } = await manualProject(client)
    await VendorService.create({
      vendorId: vendor.vendor.id,
      service: 'design',
      status: 'approved',
      active: true,
    })
    const other = await verifiedCustomer(client)
    const instant = await Project.create({
      uuid: string.uuid(),
      customerId: other.customer.id,
      status: 'draft',
    })

    await expectStatus(
      client.get(`/v1/projects/${manual.uuid}/order`).withSession(vendor.session),
      200
    )
    await expectStatus(
      client.get(`/v1/projects/${instant.uuid}/order`).withSession(vendor.session),
      404
    )

    // A technology waiting on review doesn't open them up either.
    const capability = await VendorTechnologyCapability.create({
      vendorId: vendor.vendor.id,
      technology: 'fdm',
      status: 'requested',
      isPreferred: false,
    })
    await expectStatus(
      client.get(`/v1/projects/${instant.uuid}/order`).withSession(vendor.session),
      404
    )

    // An approved one does.
    capability.status = 'approved'
    await capability.save()
    await expectStatus(
      client.get(`/v1/projects/${instant.uuid}/order`).withSession(vendor.session),
      200
    )
  })

  test('a vendor keeps access to an instant-quote project it holds an order on', async ({
    client,
  }) => {
    const { vendor } = await manualProject(client)
    const other = await verifiedCustomer(client)
    const instant = await Project.create({
      uuid: string.uuid(),
      customerId: other.customer.id,
      status: 'draft',
    })
    await Order.create({
      uuid: string.uuid(),
      customerId: other.customer.id,
      projectId: instant.id,
      vendorId: vendor.vendor.id,
      orderNumber: `ORD-${string.generateRandom(6).toUpperCase()}`,
      subtotal: '100.00',
      tax: '0.00',
      total: '100.00',
      status: 'in_progress',
      shippingMethod: 'free',
      shippingFeeAmount: '0.00',
      productionTimeBusinessDays: 5,
      productionTimeFeeAmount: '0.00',
    })

    // No approved technology (say, removed after accepting), but the order is theirs.
    await expectStatus(
      client.get(`/v1/projects/${instant.uuid}/order`).withSession(vendor.session),
      200
    )
  })
})

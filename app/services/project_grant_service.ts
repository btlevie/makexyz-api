/**
 * Access grants for anonymous instant-quote projects.
 *
 * An instant-quote project has no owner - the customer is optional and only
 * appears later, if the visitor opts into "email this quote to yourself". So
 * ownership can't authorize follow-up requests. Instead the upload response
 * carries an opaque signed grant naming the project, and the holder of that
 * grant may act on it.
 *
 * Built on Adonis's encryption service, so the token is signed, tamper-evident
 * and self-expiring with no table behind it.
 *
 * Deliberately generic in shape: a checkout session will need exactly this when
 * a guest completes checkout from an emailed link.
 */
import encryption from '@adonisjs/core/services/encryption'
import type { HttpContext } from '@adonisjs/core/http'
import Order from '#models/order'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import type Vendor from '#models/vendor'
import VendorTechnologyCapability from '#models/vendor_technology_capability'
import env from '#start/env'
import {
  actingCustomer,
  activeRole,
  cachedIsAdmin,
  isSameParty,
  loadIdentity,
  resolveIsAdmin,
} from '#services/identity_service'

/** Namespaces the signature so a grant can't be replayed as another token. */
const GRANT_PURPOSE = 'anonymous_project_grant'

const GRANT_HEADER = 'x-project-grant'

export function issueGrant(project: Project): string {
  return encryption.encrypt(project.uuid, env.get('ANONYMOUS_GRANT_TTL', '30 days'), GRANT_PURPOSE)
}

/**
 * The project uuid a presented grant authorizes, or null when absent, malformed,
 * tampered with, or expired. Never throws - a bad grant is simply no grant.
 */
export function readGrant(ctx: HttpContext): string | null {
  const token = ctx.request.header(GRANT_HEADER)
  if (!token) {
    return null
  }

  return encryption.decrypt<string>(token, GRANT_PURPOSE)
}

/**
 * Vendor statuses with project access. Suspended is included: a suspended
 * vendor can't accept new orders but still has to finish (and so see) the
 * ones already accepted. A vendor still onboarding or awaiting review hasn't
 * been vetted and gets no access - see docs/VENDOR_ONBOARDING.md.
 */
export const VETTED_VENDOR_STATUSES: Vendor['status'][] = ['active', 'suspended']

/**
 * Whether the caller is acting as a vetted vendor: the session's active role
 * is `vendor` (identity_service.ts) and their Vendor record is active or
 * suspended. A user who is also a customer gets no vendor powers while
 * acting as a customer. Async - always `await` it.
 */
export async function isVendor(ctx: HttpContext): Promise<boolean> {
  if ((await activeRole(ctx)) !== 'vendor') return false
  const { vendor } = await loadIdentity(ctx)
  return !!vendor && VETTED_VENDOR_STATUSES.includes(vendor.status)
}

/** Per-request cache for vendorPrints - several checks can run in one request. */
const printsCache = new WeakMap<HttpContext, Promise<boolean>>()

/**
 * Whether the vendor has an approved printing technology. Instant-quote
 * projects are printing work, so only these vendors reach them; a vendor
 * offering only services (design, scanning, CNC) works on its own manual
 * projects - see docs/VENDOR_ONBOARDING.md.
 */
function vendorPrints(ctx: HttpContext, vendor: Vendor): Promise<boolean> {
  let cached = printsCache.get(ctx)
  if (!cached) {
    cached = VendorTechnologyCapability.query()
      .where('vendorId', vendor.id)
      .where('status', 'approved')
      .first()
      .then((capability) => capability !== null)
    printsCache.set(ctx, cached)
  }
  return cached
}

/**
 * Whether the caller may reach instant-quote projects beyond their own:
 * admins, and vetted vendors acting as vendors (isVendor) with an approved
 * printing technology. Every caller of this is about instant-quote work (lock
 * overrides, staff quote edits, slicing progress); which project exactly is
 * canReachProject's call. Async - always `await` it (an un-awaited Promise is
 * truthy).
 */
export async function canReachAnyProject(ctx: HttpContext): Promise<boolean> {
  if (await resolveIsAdmin(ctx)) return true
  if (!(await isVendor(ctx))) return false
  const { vendor } = await loadIdentity(ctx)
  return !!vendor && (await vendorPrints(ctx, vendor))
}

/**
 * Admin only - an active `admins` record. Synchronous: it reads what the
 * admin route middleware (admin_middleware.ts) resolved for this request, so
 * it's false anywhere that middleware didn't run (fails closed); outside the
 * admin group use `await resolveIsAdmin(ctx)`. Used for admin-only actions
 * like splitting a quote. Any future path that assigns a vendor to an order
 * (e.g. an admin force-assign) must refuse a same-party pairing -
 * identity_service.ts#isSameParty.
 */
export function isAdmin(ctx: HttpContext): boolean {
  return cachedIsAdmin(ctx)
}

/**
 * Whether admin/vendor access reaches this project. An instant-quote project
 * is white-label printing work any vetted vendor with an approved technology
 * may need to see (canReachAnyProject) - and a vendor that already holds an
 * order on it keeps access even if its technologies change. A manual project
 * belongs to one vendor and its customer (docs/plans/manual_quotes.md,
 * section 3) - only admins and that vendor, whatever it offers.
 * Never the vendor's own project as a customer: a user who is both can't use
 * vendor powers (lock overrides and the like) on their own work.
 */
export async function canReachProject(ctx: HttpContext, project: Project): Promise<boolean> {
  if (await resolveIsAdmin(ctx)) return true
  if (!(await isVendor(ctx))) return false
  const { vendor } = await loadIdentity(ctx)
  if (!vendor) return false
  if (project.source === 'manual') {
    if (vendor.id !== project.vendorId) return false
  } else if (!(await vendorPrints(ctx, vendor))) {
    const holdsOrder = await Order.query()
      .where('projectId', project.id)
      .where('vendorId', vendor.id)
      .first()
    if (!holdsOrder) return false
  }
  return !(await isSameParty({ customerId: project.customerId, vendor }))
}

/**
 * The project for an endpoint open to admins/vendors and to the project's
 * own customer or grant holder: admins and vendors (as far as
 * canReachProject allows) by uuid alone, everyone else through
 * resolveProject. Null = 404.
 */
export async function resolveProjectAsAdminVendorOrOwner(
  ctx: HttpContext,
  projectUuid: string
): Promise<Project | null> {
  // Any vetted vendor (not only canReachAnyProject's printing vendors), so a
  // service-only vendor still reaches its own manual projects.
  if ((await resolveIsAdmin(ctx)) || (await isVendor(ctx))) {
    const project = await Project.findBy('uuid', projectUuid)
    if (project && (await canReachProject(ctx, project))) return project
  }
  return resolveProject(ctx, projectUuid)
}

/**
 * Resolves a project file the caller may act on, by the same routes as
 * resolveProject plus admin/vendor access - they need to reach anyone's file,
 * since correcting someone else's part is the entire point of the override.
 *
 * Preloads `project` (needed for the grant check), `sliceVariants` (needed by
 * every caller so far, which all reset slice data), `material` with its
 * `colors` (needed to resolve/validate a project file's color), and `color`
 * itself - every caller now serializes these via ProjectFileTransformer,
 * including their unchanged/no-op return paths.
 */
export async function resolveProjectFile(
  ctx: HttpContext,
  fileUuid: string
): Promise<ProjectFile | null> {
  const projectFile = await ProjectFile.query()
    .where('uuid', fileUuid)
    .preload('project')
    .preload('sliceVariants')
    .preload('material', (query) => query.preload('colors'))
    .preload('color')
    .first()

  if (!projectFile || !projectFile.project) {
    return null
  }

  if (await canReachProject(ctx, projectFile.project)) {
    return projectFile
  }

  // A customer-cancelled project (every file removed) is gone for everyone
  // but admins/vendors - its grant and its owner's account no longer reach it.
  if (projectFile.project.status === 'cancelled') {
    return null
  }

  if (readGrant(ctx) === projectFile.project.uuid) {
    return projectFile
  }

  const customer = await actingCustomer(ctx)
  if (!customer) {
    return null
  }

  return projectFile.project.customerId === customer.id ? projectFile : null
}

/**
 * Resolves a project the caller is allowed to act on, by either route: an
 * authenticated customer (acting as a customer) who owns it, or a valid grant
 * naming it.
 *
 * Returns null rather than throwing so callers can 404 uniformly - deliberately
 * not distinguishing "no such project" from "not yours", which would confirm
 * the existence of other people's projects.
 */
export async function resolveProject(
  ctx: HttpContext,
  projectUuid: string
): Promise<Project | null> {
  // A project cancelled by its customer (every file removed, see
  // instant_quote_file_service.ts) is no longer reachable by grant or account.
  if (readGrant(ctx) === projectUuid) {
    return Project.query().where('uuid', projectUuid).whereNot('status', 'cancelled').first()
  }

  const customer = await actingCustomer(ctx)
  if (!customer) {
    return null
  }

  return Project.query()
    .where('uuid', projectUuid)
    .where('customerId', customer.id)
    .whereNot('status', 'cancelled')
    .first()
}

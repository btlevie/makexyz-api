/**
 * Removing a part from an instant quote, before checkout.
 *
 * The price must never outlive the part: the latest quote revision that lists
 * the removed file is replaced by a new revision without it (quantities on the
 * remaining parts carry forward), or retired when nothing priceable is left.
 *
 * Removing the last file cancels the project instead of deleting it. Project
 * and quote rows are the funnel record and stay (see
 * purge_expired_projects.ts); a `cancelled` project is simply unreachable
 * through its grant or the customer's account (project_grant_service.ts), so
 * the visitor's link stops working. Old revisions keep their quote items with
 * `project_file_id` set to null, the same as after a purge.
 */
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import AuditEvent from '#models/audit_event'
import Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import { autoQuoteProjectIfReady } from '#services/auto_quote_service'

/** Revisions still open to the customer, which a removal may supersede or retire. */
const OPEN_QUOTE_STATUSES = ['draft', 'needs_review'] as const

export interface RemoveFileResult {
  /** True when this was the project's last file and the project was cancelled. */
  projectCancelled: boolean
  /** The new revision without the removed part, when one was written. */
  quote: Quote | null
}

/**
 * Removes a file from its instant-quote project. Callers check access and the
 * technology lock (findTechnologyLock) first: once checkout has started or the
 * quote was accepted, a part can't be removed.
 *
 * Expects `projectFile.project` and `projectFile.sliceVariants` preloaded
 * (resolveProjectFile does both).
 */
export async function removeInstantQuoteFile(
  projectFile: ProjectFile,
  actorUserId: number | null
): Promise<RemoveFileResult> {
  const project = projectFile.project

  // Everything this file put in storage, deleted key by key after the rows are
  // gone (same reasoning as purge_expired_projects.ts).
  const storageKeys = [
    projectFile.fileStorageKey,
    projectFile.gcodeStorageKey,
    projectFile.previewStorageKey,
    ...projectFile.sliceVariants.map((variant) => variant.gcodeStorageKey),
  ].filter((key): key is string => !!key)

  // The latest open revision, and whether it prices this file - read before
  // the delete, which nulls the item's project_file_id.
  const latestOpen = await Quote.query()
    .where('projectId', project.id)
    .whereIn('status', [...OPEN_QUOTE_STATUSES])
    .preload('items')
    .orderBy('revision', 'desc')
    .first()
  const latestPricesFile = !!latestOpen?.items.some((item) => item.projectFileId === projectFile.id)
  // A part still slicing holds back pricing for the project's other parts.
  const wasSlicing = projectFile.status === 'pending' || projectFile.status === 'processing'

  let projectCancelled = false
  await db.transaction(async (trx) => {
    // Serializes with persistQuote and a concurrent removal of the project's
    // other file, so "was this the last one" is answered once.
    await Project.query({ client: trx }).where('id', project.id).forUpdate().first()

    await projectFile.useTransaction(trx).related('sliceVariants').query().delete()
    await projectFile.useTransaction(trx).delete()

    const remaining = await ProjectFile.query({ client: trx })
      .where('projectId', project.id)
      .count('* as total')
    if (Number(remaining[0].$extras.total) === 0) {
      project.useTransaction(trx)
      project.status = 'cancelled'
      await project.save()
      // Nothing left to buy: retire every open revision.
      await Quote.query({ client: trx })
        .where('projectId', project.id)
        .whereIn('status', [...OPEN_QUOTE_STATUSES])
        .update({ status: 'rejected', updated_at: DateTime.now().toSQL() })
      projectCancelled = true
    }

    await AuditEvent.create(
      {
        entityType: 'project_file',
        entityId: projectFile.id,
        eventType: 'deleted',
        userId: actorUserId,
        payload: {
          reason: 'removed_from_instant_quote',
          projectUuid: project.uuid,
          fileUuid: projectFile.uuid,
          originalName: projectFile.originalName,
          projectCancelled,
        },
      },
      { client: trx }
    )
  })

  let quote: Quote | null = null
  if (!projectCancelled && latestOpen && latestPricesFile) {
    // Reprice now, without waiting for any other file still slicing.
    quote = await autoQuoteProjectIfReady(project.id, { evenIfSlicing: true })
    if (!quote) {
      // Nothing left that can be priced (the other files failed slicing, or
      // pricing is unavailable): retire the revision that still lists the
      // removed part rather than keep offering it.
      await Quote.query()
        .where('id', latestOpen.id)
        .whereIn('status', [...OPEN_QUOTE_STATUSES])
        .update({ status: 'rejected', updated_at: DateTime.now().toSQL() })
    }
  } else if (!projectCancelled && wasSlicing) {
    // The removed part was still slicing, so parts that finished meanwhile
    // were waiting on it to be priced. Price them now, unless another part is
    // still slicing (autoQuoteProjectIfReady then waits for that one).
    const pricedFileIds = new Set(latestOpen?.items.map((item) => item.projectFileId) ?? [])
    const remaining = await ProjectFile.query().where('projectId', project.id).select('id', 'status')
    if (remaining.some((file) => file.status === 'completed' && !pricedFileIds.has(file.id))) {
      quote = await autoQuoteProjectIfReady(project.id)
    }
  }

  for (const key of storageKeys) {
    try {
      await drive.use('s3').delete(key)
    } catch (error) {
      // Best effort: the rows are already gone, and an orphaned object is
      // cheaper than failing the customer's request.
      logger.warn(
        { projectUuid: project.uuid, storageKey: key, error: String(error) },
        'Failed to delete a removed file from storage'
      )
    }
  }

  return { projectCancelled, quote }
}

/**
 * Prohibited-item checks on instant-quote file names (docs/plans/manual_quotes.md,
 * section 8). The upload is never blocked - the customer may be anonymous and
 * a name can mislead - but a file whose name contains an **unambiguous**
 * prohibited term ("auto sear", "glock switch", "solvent trap"...) is flagged
 * `prohibited_item_suspected`. Every quote that includes it is then held as
 * `needs_review` with that reason (quote_generation_service.ts), so there's no
 * price and no checkout until a moderator clears it (a `project_file` case).
 *
 * Ambiguous terms ("frame", "slide", "trigger", "upper", "magazine") are
 * everyday part names, and a file name gives no context to tell them apart,
 * so they only leave an evaluation behind - they never hold a quote. Likewise
 * a prohibited rule an admin set to shadow never flags.
 *
 * Messages, quotes and profiles get the same rules through their own paths;
 * a manual project's files were already checked as message attachments.
 */
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import ModerationCase from '#models/moderation_case'
import type Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import { recordSubjectEvaluation } from '#services/content_moderation_service'
import { moderateMessage, type HitRecord } from '#services/moderation/pipeline'
import { hasAnyCapableVendor } from '#services/order_routing_service'
import { getRequiredTechnologiesForQuote } from '#services/quote_generation_service'

export const PROHIBITED_REVIEW_REASON = 'prohibited_item_suspected' as const

/** "Auto_Sear-v2.final.STL" -> "Auto Sear v2 final": separators become spaces so terms match as words. */
export function fileNameText(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName
  return base
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[_.\-+]+/g, ' ')
    .trim()
}

/** An enforced prohibited-item rule that decided "block" - an unambiguous term. */
export function isUnambiguousProhibitedHit(hit: HitRecord): boolean {
  return hit.ruleId.startsWith('prohibited.') && hit.action === 'block' && !hit.shadow
}

/**
 * Checks one uploaded file's name. Flags the file (and opens a case) on an
 * unambiguous prohibited term; records an evaluation whenever a prohibited
 * rule fired at all. Best effort: a failure is logged and the upload stands.
 */
export async function checkInstantQuoteFileName(
  projectFile: ProjectFile,
  project: Project
): Promise<boolean> {
  try {
    const text = fileNameText(projectFile.originalName)
    if (!text) return false
    const outcome = await moderateMessage({
      text,
      senderRole: 'customer',
      channel: 'web',
      conversation: { kind: 'profile', isFirstMessage: false, orderStatus: null },
    })
    const prohibitedHits = outcome.hits.filter((hit) => hit.ruleId.startsWith('prohibited.'))
    if (prohibitedHits.length === 0) return false
    const flagged = prohibitedHits.some(isUnambiguousProhibitedHit)

    await db.transaction(async (trx) => {
      await recordSubjectEvaluation(
        { type: 'project_file', id: projectFile.id, customerId: project.customerId },
        outcome,
        trx
      )
      if (!flagged) return
      projectFile.useTransaction(trx)
      projectFile.moderationFlag = PROHIBITED_REVIEW_REASON
      await projectFile.save()
      await ModerationCase.create(
        {
          uuid: string.uuid(),
          messageId: null,
          subjectType: 'project_file',
          subjectId: projectFile.id,
          customerId: project.customerId,
          vendorId: null,
          source: 'prohibited_item',
          priority: 30,
          status: 'open',
          missedByAutomation: false,
          details: {
            subject: 'project_file',
            fileName: projectFile.originalName,
            projectUuid: project.uuid,
            rules: prohibitedHits.map((hit) => hit.ruleId),
          },
        },
        { client: trx }
      )
    })
    return flagged
  } catch (error) {
    logger.error(
      { projectFileUuid: projectFile.uuid, error: String(error) },
      'File name moderation failed; the upload stands'
    )
    return false
  }
}

/** Whether any of these files is held for a moderator. */
export function hasFlaggedFile(files: (ProjectFile | null | undefined)[]): boolean {
  return files.some((file) => file?.moderationFlag === PROHIBITED_REVIEW_REASON)
}

/**
 * A moderator cleared a flagged file name: the flag goes, and each lineage's
 * latest quote held only for it is released - back to `draft`, or to
 * `needs_review` / unfulfillable if that check still applies. Updated in
 * place: the price lines don't change, only whether the customer may act.
 */
export async function clearFileNameFlag(projectFile: ProjectFile): Promise<void> {
  if (projectFile.moderationFlag === null) return
  projectFile.moderationFlag = null
  await projectFile.save()
  if (!projectFile.projectId) return

  const stillFlagged = await ProjectFile.query()
    .where('projectId', projectFile.projectId)
    .whereNotNull('moderationFlag')
    .first()
  if (stillFlagged) return

  const held = await Quote.query()
    .where('projectId', projectFile.projectId)
    .where('status', 'needs_review')
    .where('reviewReason', PROHIBITED_REVIEW_REASON)
  for (const quote of held) {
    const technologies = await getRequiredTechnologiesForQuote(quote)
    const fulfillable = await hasAnyCapableVendor(technologies)
    quote.merge(
      fulfillable
        ? { status: 'draft', reviewReason: null }
        : { status: 'needs_review', reviewReason: 'unfulfillable_technology_mix' }
    )
    await quote.save()
  }
}

/**
 * A moderator confirmed the file is prohibited: it stays flagged, so every
 * quote with it stays held (never priced, never payable).
 */
export async function confirmFileNameFlag(projectFile: ProjectFile): Promise<void> {
  if (projectFile.moderationFlag === PROHIBITED_REVIEW_REASON) return
  projectFile.moderationFlag = PROHIBITED_REVIEW_REASON
  await projectFile.save()
}

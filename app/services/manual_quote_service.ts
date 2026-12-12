/**
 * Manual quotes: a vendor writes, sends and revises a quote on one of their
 * manual projects (docs/plans/manual_quotes.md, section 4).
 *
 * - **Lines are freeform**: part, service and shipping lines, each with a
 *   description, quantity and unit price, optionally tied to one of the
 *   project's files and a material. Totals are computed here in integer cents
 *   (each line rounded once); a client's totals are never trusted.
 * - **Drafts** are private to the vendor and can be edited or deleted. A
 *   project has one quote lineage and at most one draft at a time; a new draft
 *   after a send is the next revision (`origin_quote_id` = the lineage root).
 * - **Sending** re-checks the vendor (active, current agreement, payout
 *   method ready), requires at least one part/service line and exactly one
 *   shipping line, and moderates the notes and line descriptions like a
 *   message (`kind = profile`, subject `quote`). A block is refused with the
 *   reason and the quote stays a draft. Text a person must check holds the
 *   quote as `needs_review` until a moderator approves it.
 * - On send: `sent_at`, `expires_at` (default 30 days, at most 90) and the
 *   commission rate are snapshotted, the previous sent revision becomes
 *   `rejected` / `superseded`, the thread gets a `quote_ref` system message
 *   (which notifies the customer), and outlier checks may open a case.
 * - ExpireManualQuotes rejects sent quotes past their expiry as `abandoned`.
 *
 * Commission and expected payout are vendor-facing only; the customer never
 * sees them.
 */
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import manualQuotesConfig from '#config/manual_quotes'
import env from '#start/env'
import AuditEvent from '#models/audit_event'
import Conversation from '#models/conversation'
import Material from '#models/material'
import ModerationCase from '#models/moderation_case'
import type Project from '#models/project'
import ProjectFile from '#models/project_file'
import Quote from '#models/quote'
import QuoteItem from '#models/quote_item'
import type Vendor from '#models/vendor'
import { moderateContent, supersedeOpenCases } from '#services/content_moderation_service'
import { postSystemMessage, submitMessage } from '#services/message_service'
import ConversationParticipant from '#models/conversation_participant'
import Address from '#models/address'
import { createAddress } from '#services/address_service'
import { getTaxCalculator, type TaxLineItem } from '#services/tax_calculator_service'
import { fromCents, toCents } from '#services/payout_calculation_service'
import { hasCurrentAgreement } from '#services/vendor_onboarding_service'
import { isPayoutMethodReady } from '#services/vendor_payout_method_service'
import { isSameParty } from '#services/identity_service'

export type LineKind = QuoteItem['lineKind']

export class ManualQuoteError extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409 | 422 = 422
  ) {
    super(message)
    this.name = 'ManualQuoteError'
  }
}

/** Moderation refused the quote's text - it stays a draft. */
export class QuoteBlockedError extends Error {
  constructor(readonly reason: string) {
    super(reason)
    this.name = 'QuoteBlockedError'
  }
}

export interface LineInput {
  lineKind: LineKind
  description: string
  quantity: number
  /** Decimal string, at most 2 places. */
  unitPrice: string
  projectFileUuid?: string | null
  materialUuid?: string | null
}

export interface DraftInput {
  lines?: LineInput[]
  notes?: string | null
  quotedDestinationCountry?: string
  quotedDestinationPostalCode?: string | null
}

/* ------------------------------------------------------------------------ */
/* Money                                                                      */
/* ------------------------------------------------------------------------ */

/**
 * The platform commission rate (percent) from MANUAL_QUOTE_COMMISSION_RATE,
 * or the default. An unset or malformed value never means zero.
 */
export function commissionRate(): string {
  const raw = env.get('MANUAL_QUOTE_COMMISSION_RATE')?.trim()
  if (raw && /^\d{1,2}(\.\d{1,2})?$/.test(raw)) {
    return Number(raw).toFixed(2)
  }
  if (raw) {
    logger.warn({ raw }, 'Invalid MANUAL_QUOTE_COMMISSION_RATE; using the default')
  }
  return manualQuotesConfig.defaultCommissionRate
}

export interface LineTotals {
  lines: { lineKind: LineKind; totalCents: number }[]
  /** Part and service lines. */
  subtotalCents: number
  shippingCents: number
  /** Before tax: subtotal + shipping. */
  totalCents: number
}

/** Line and quote totals in integer cents. Pure. */
export function computeTotals(
  lines: Pick<LineInput, 'lineKind' | 'quantity' | 'unitPrice'>[]
): LineTotals {
  const computed = lines.map((line) => ({
    lineKind: line.lineKind,
    totalCents: toCents(line.unitPrice) * line.quantity,
  }))
  const subtotalCents = computed
    .filter((line) => line.lineKind !== 'shipping')
    .reduce((sum, line) => sum + line.totalCents, 0)
  const shippingCents = computed
    .filter((line) => line.lineKind === 'shipping')
    .reduce((sum, line) => sum + line.totalCents, 0)
  return {
    lines: computed,
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
  }
}

/**
 * What the vendor is paid for these lines at `rate` percent: each part or
 * service line less commission (rounded once, per line), plus every shipping
 * line in full. Pure - the payout itself (Step 5) is computed from the
 * order's immutable lines the same way.
 */
export function expectedPayoutCents(
  lines: { lineKind: LineKind; totalCents: number }[],
  rate: string
): number {
  const keep = 1 - Number(rate) / 100
  return lines.reduce(
    (sum, line) =>
      sum + (line.lineKind === 'shipping' ? line.totalCents : Math.round(line.totalCents * keep)),
    0
  )
}

/** Clamps the vendor's validity to 1..maxDays, defaulting when unset. */
export function expiryDays(requested?: number | null): number {
  const { defaultDays, maxDays } = manualQuotesConfig.expiry
  if (!requested) return defaultDays
  return Math.min(maxDays, Math.max(1, Math.floor(requested)))
}

/* ------------------------------------------------------------------------ */
/* Outliers                                                                   */
/* ------------------------------------------------------------------------ */

/** Why a quote looks unusual - never blocking. Pure. */
export function outlierReasons(
  lines: Pick<LineInput, 'lineKind' | 'quantity' | 'unitPrice'>[],
  previousTotalCents: number | null
): string[] {
  const rules = manualQuotesConfig.outliers
  const totals = computeTotals(lines)
  const reasons: string[] = []
  if (totals.totalCents > toCents(rules.totalCeiling)) {
    reasons.push('total_above_ceiling')
  }
  if (
    lines.some(
      (line) =>
        line.lineKind !== 'shipping' &&
        line.quantity >= rules.bulkQuantity &&
        toCents(line.unitPrice) < toCents(rules.unitPriceFloor)
    )
  ) {
    reasons.push('bulk_unit_price_below_floor')
  }
  if (
    totals.subtotalCents > 0 &&
    totals.shippingCents > totals.subtotalCents * rules.shippingShareMax
  ) {
    reasons.push('shipping_share_high')
  }
  if (previousTotalCents !== null && previousTotalCents > 0 && totals.totalCents > 0) {
    const ratio = totals.totalCents / previousTotalCents
    if (ratio >= rules.revisionJumpFactor || ratio <= 1 / rules.revisionJumpFactor) {
      reasons.push('revision_jump')
    }
  }
  return reasons
}

/* ------------------------------------------------------------------------ */
/* Lookups                                                                    */
/* ------------------------------------------------------------------------ */

/** One of the project's quotes, or a 404. */
export async function findProjectQuote(project: Project, quoteUuid: string): Promise<Quote> {
  const quote = await Quote.query()
    .where('uuid', quoteUuid)
    .where('projectId', project.id)
    .preload('items', (items) => items.preload('projectFile').preload('material'))
    .first()
  if (!quote) throw new ManualQuoteError('Quote not found', 404)
  return quote
}

export async function listProjectQuotes(project: Project): Promise<Quote[]> {
  return Quote.query()
    .where('projectId', project.id)
    .preload('items', (items) => items.preload('projectFile').preload('material'))
    .orderBy('revision', 'desc')
}

async function audit(quote: Quote, userId: number | null, action: string, details = {}) {
  await AuditEvent.create({
    entityType: 'quote',
    entityId: quote.id,
    eventType: 'updated',
    userId,
    payload: { action, quoteUuid: quote.uuid, ...details },
  })
}

/* ------------------------------------------------------------------------ */
/* Drafts                                                                     */
/* ------------------------------------------------------------------------ */

function assertManualProject(project: Project, vendor: Vendor) {
  if (project.source !== 'manual' || project.vendorId !== vendor.id) {
    throw new ManualQuoteError('Project not found', 404)
  }
  if (!['draft', 'quoted'].includes(project.status)) {
    throw new ManualQuoteError(`A ${project.status} project can't be quoted.`, 409)
  }
}

function assertVendorActive(vendor: Vendor) {
  if (vendor.status !== 'active') {
    throw new ManualQuoteError('Only active vendors can quote', 409)
  }
}

/** Resolves line references to this project's files and to materials, and computes each line's total. */
async function buildLines(project: Project, lines: LineInput[]) {
  const fileUuids = [...new Set(lines.map((line) => line.projectFileUuid).filter(Boolean))]
  const materialUuids = [...new Set(lines.map((line) => line.materialUuid).filter(Boolean))]
  const [files, materials] = await Promise.all([
    fileUuids.length
      ? ProjectFile.query()
          .where('projectId', project.id)
          .whereIn('uuid', fileUuids as string[])
      : [],
    materialUuids.length ? Material.query().whereIn('uuid', materialUuids as string[]) : [],
  ])
  const fileByUuid = new Map(files.map((file) => [file.uuid, file]))
  const materialByUuid = new Map(materials.map((material) => [material.uuid, material]))

  return lines.map((line) => {
    const file = line.projectFileUuid ? fileByUuid.get(line.projectFileUuid) : null
    if (line.projectFileUuid && !file) {
      throw new ManualQuoteError(`File ${line.projectFileUuid} isn't part of this project.`)
    }
    const material = line.materialUuid ? materialByUuid.get(line.materialUuid) : null
    if (line.materialUuid && !material) {
      throw new ManualQuoteError(`Unknown material ${line.materialUuid}.`)
    }
    if (line.lineKind === 'shipping' && (file || material)) {
      throw new ManualQuoteError("A shipping line can't name a file or material.")
    }
    return {
      lineKind: line.lineKind,
      description: line.description.trim(),
      quantity: line.quantity,
      unitPrice: fromCents(toCents(line.unitPrice)),
      total: fromCents(toCents(line.unitPrice) * line.quantity),
      projectFileId: file?.id ?? null,
      materialId: material?.id ?? null,
    }
  })
}

function applyTotals(
  quote: Quote,
  lines: Pick<LineInput, 'lineKind' | 'quantity' | 'unitPrice'>[]
) {
  const totals = computeTotals(lines)
  quote.merge({
    subtotal: fromCents(totals.subtotalCents),
    shippingFeeAmount: fromCents(totals.shippingCents),
    tax: '0.00',
    total: fromCents(totals.totalCents),
  })
}

async function replaceLines(
  quote: Quote,
  built: Awaited<ReturnType<typeof buildLines>>,
  trx: TransactionClientContract
) {
  await QuoteItem.query({ client: trx }).where('quoteId', quote.id).delete()
  if (built.length > 0) {
    await QuoteItem.createMany(
      built.map((line) => ({
        quoteId: quote.id,
        itemType: line.lineKind,
        lineKind: line.lineKind,
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        total: line.total,
        projectFileId: line.projectFileId,
        materialId: line.materialId,
      })),
      { client: trx }
    )
  }
}

/**
 * Starts a draft on the project: revision 1, or the next revision after the
 * last one. Only one draft (or held quote) at a time, and none once accepted.
 */
export async function createDraft(
  vendor: Vendor,
  project: Project,
  input: DraftInput,
  actorUserId: number | null
): Promise<Quote> {
  assertVendorActive(vendor)
  assertManualProject(project, vendor)
  if (!input.quotedDestinationCountry) {
    throw new ManualQuoteError('Say which country you priced shipping to.')
  }
  const destinationCountry = input.quotedDestinationCountry.toUpperCase()

  const built = await buildLines(project, input.lines ?? [])
  const quote = await db.transaction(async (trx) => {
    const existing = await Quote.query({ client: trx })
      .where('projectId', project.id)
      .orderBy('revision', 'asc')
      .forUpdate()
    if (existing.some((q) => q.status === 'draft' || q.status === 'needs_review')) {
      throw new ManualQuoteError('This project already has a draft - edit that one.', 409)
    }
    if (existing.some((q) => q.status === 'accepted')) {
      throw new ManualQuoteError('This project already has an accepted quote.', 409)
    }
    const root = existing[0] ?? null
    const created = new Quote()
    created.useTransaction(trx)
    created.merge({
      uuid: string.uuid(),
      projectId: project.id,
      vendorId: vendor.id,
      createdById: actorUserId,
      revision: (existing.at(-1)?.revision ?? 0) + 1,
      originQuoteId: root ? root.lineageRootId : null,
      status: 'draft',
      generatedBy: 'user',
      notes: input.notes?.trim() || null,
      quotedDestinationCountry: destinationCountry,
      quotedDestinationPostalCode: input.quotedDestinationPostalCode?.trim() || null,
    })
    applyTotals(created, built)
    await created.save()
    await replaceLines(created, built, trx)
    return created
  })
  await audit(quote, actorUserId, 'manual_quote_drafted', { revision: quote.revision })
  return findProjectQuote(project, quote.uuid)
}

/** Edits a draft. Lines, when given, replace every line. */
export async function updateDraft(
  vendor: Vendor,
  project: Project,
  quote: Quote,
  input: DraftInput
): Promise<Quote> {
  assertManualProject(project, vendor)
  if (quote.status !== 'draft') {
    throw new ManualQuoteError('Only a draft can be edited - start a new revision instead.', 409)
  }
  const built = input.lines ? await buildLines(project, input.lines) : null
  await db.transaction(async (trx) => {
    quote.useTransaction(trx)
    if (input.notes !== undefined) quote.notes = input.notes?.trim() || null
    if (input.quotedDestinationCountry) {
      quote.quotedDestinationCountry = input.quotedDestinationCountry.toUpperCase()
    }
    if (input.quotedDestinationPostalCode !== undefined) {
      quote.quotedDestinationPostalCode = input.quotedDestinationPostalCode?.trim() || null
    }
    if (built) {
      applyTotals(quote, built)
      await replaceLines(quote, built, trx)
    }
    await quote.save()
  })
  return findProjectQuote(project, quote.uuid)
}

export async function deleteDraft(vendor: Vendor, project: Project, quote: Quote) {
  assertManualProject(project, vendor)
  if (quote.status !== 'draft') {
    throw new ManualQuoteError('Only a draft can be deleted.', 409)
  }
  await db.transaction(async (trx) => {
    await QuoteItem.query({ client: trx }).where('quoteId', quote.id).delete()
    quote.useTransaction(trx)
    await quote.delete()
  })
}

/* ------------------------------------------------------------------------ */
/* Sending                                                                    */
/* ------------------------------------------------------------------------ */

/** Why this vendor can't send quotes right now (empty = they can). */
export function eligibilityProblems(vendor: Vendor): string[] {
  const problems: string[] = []
  if (vendor.status !== 'active') problems.push('your account is not active')
  if (!hasCurrentAgreement(vendor)) problems.push('accept the current vendor agreement')
  if (!isPayoutMethodReady(vendor)) problems.push('finish setting up how you get paid')
  return problems
}

function assertSendableLines(items: QuoteItem[]) {
  if (!items.some((item) => item.lineKind !== 'shipping')) {
    throw new ManualQuoteError('Add at least one part or service line.')
  }
  if (items.filter((item) => item.lineKind === 'shipping').length !== 1) {
    throw new ManualQuoteError(
      'Add exactly one shipping line (it can be 0.00 for pickup or free shipping).'
    )
  }
}

function moderatedText(quote: Quote): string {
  return [quote.notes, ...quote.items.map((item) => item.description)]
    .filter((part): part is string => !!part && part.trim().length > 0)
    .join('\n')
}

/**
 * Sends a draft. Throws QuoteBlockedError when moderation refuses the text.
 * Returns the quote as `sent`, or `needs_review` when a person must check it
 * first (a moderator's approval then finishes the send - see
 * completeHeldSend).
 */
export async function sendQuote(
  vendor: Vendor,
  project: Project,
  quote: Quote,
  options: { expiresInDays?: number | null },
  actorUserId: number | null
): Promise<Quote> {
  assertManualProject(project, vendor)
  if (quote.status !== 'draft') {
    throw new ManualQuoteError('Only a draft can be sent.', 409)
  }
  // Nobody quotes themselves - identity_service.ts#isSameParty.
  if (await isSameParty({ customerId: project.customerId, vendor })) {
    throw new ManualQuoteError("You can't send a quote to your own customer account.", 409)
  }
  const problems = eligibilityProblems(vendor)
  if (problems.length > 0) {
    throw new ManualQuoteError(`You can't send quotes yet: ${problems.join('; ')}.`, 409)
  }
  assertSendableLines(quote.items)

  const now = DateTime.now()
  const expiresAt = now.plus({ days: expiryDays(options.expiresInDays) })
  const text = moderatedText(quote)
  const moderation = text
    ? await moderateContent({ type: 'quote', id: quote.id, vendorId: vendor.id }, text, {
        senderRole: 'vendor',
      })
    : null
  if (moderation?.status === 'blocked') {
    throw new QuoteBlockedError(moderation.reason!)
  }

  if (moderation?.status === 'pending_review') {
    // Held: the validity window is already running from now.
    quote.merge({ status: 'needs_review', reviewReason: 'moderation', expiresAt })
    await quote.save()
    await audit(quote, actorUserId, 'manual_quote_held_for_review')
    return quote
  }

  await completeSend(quote, project, expiresAt, actorUserId)
  return findProjectQuote(project, quote.uuid)
}

/**
 * The send itself: snapshot, supersede the previous sent revision, mark the
 * project quoted, then (after commit) tell the thread and check for outliers.
 */
async function completeSend(
  quote: Quote,
  project: Project,
  expiresAt: DateTime,
  actorUserId: number | null
) {
  const now = DateTime.now()
  const previous = await db.transaction(async (trx) => {
    const lineage = await Quote.query({ client: trx })
      .where('projectId', project.id)
      .orderBy('revision', 'desc')
      .forUpdate()
    const priorSent = lineage.find((q) => q.status === 'sent' && q.id !== quote.id) ?? null
    if (priorSent) {
      priorSent.useTransaction(trx)
      priorSent.merge({
        status: 'rejected',
        rejectionReason: 'superseded',
        rejectedAt: now,
        supersededByQuoteId: quote.id,
      })
      await priorSent.save()
    }
    quote.useTransaction(trx)
    quote.merge({
      status: 'sent',
      reviewReason: null,
      sentAt: now,
      expiresAt,
      commissionRate: commissionRate(),
    })
    await quote.save()
    project.useTransaction(trx)
    project.status = 'quoted'
    await project.save()
    return priorSent
  })

  await audit(quote, actorUserId, 'manual_quote_sent', {
    revision: quote.revision,
    total: quote.total,
    supersededQuoteUuid: previous?.uuid ?? null,
  })
  // Formatted from cents: SQLite (tests) hands decimals back as numbers.
  const total = fromCents(toCents(quote.total))
  await postQuoteMessage(
    project,
    quote,
    previous
      ? `The manufacturer sent revised quote #${quote.revision} (replacing #${previous.revision}): ${total} before tax, valid until ${expiresAt.toISODate()}.`
      : `The manufacturer sent a quote: ${total} before tax, valid until ${expiresAt.toISODate()}.`
  )
  await flagOutliers(quote, previous)
}

async function postQuoteMessage(project: Project, quote: Quote, body: string) {
  if (!project.conversationId) return
  try {
    const conversation = await Conversation.findOrFail(project.conversationId)
    await postSystemMessage(conversation, body, {
      kind: 'quote_ref',
      type: 'quote',
      id: quote.id,
      uuid: quote.uuid,
    })
  } catch (error) {
    // The quote is sent either way; the thread note is best effort.
    logger.error(
      { quoteUuid: quote.uuid, error: String(error) },
      'Failed to post the quote message'
    )
  }
}

async function flagOutliers(quote: Quote, previous: Quote | null) {
  await quote.load('items')
  const reasons = outlierReasons(
    quote.items.map((item) => ({
      lineKind: item.lineKind,
      quantity: item.quantity,
      unitPrice: String(item.unitPrice),
    })),
    previous ? toCents(previous.total) : null
  )
  if (reasons.length === 0) return
  await ModerationCase.create({
    uuid: string.uuid(),
    messageId: null,
    subjectType: 'quote',
    subjectId: quote.id,
    vendorId: quote.vendorId,
    customerId: null,
    source: 'quote_outlier',
    priority: 70,
    status: 'open',
    missedByAutomation: false,
    details: {
      subject: 'quote',
      reasons,
      total: quote.total,
      previousTotal: previous?.total ?? null,
    },
  })
}

/* ------------------------------------------------------------------------ */
/* Moderator decisions on a held quote                                        */
/* ------------------------------------------------------------------------ */

/** A moderator approved a held quote's text: the send goes ahead. */
export async function completeHeldSend(quote: Quote, moderatorUserId: number) {
  if (quote.status !== 'needs_review' || quote.reviewReason !== 'moderation') return
  const project = await quote.related('project').query().firstOrFail()
  // The window has been running since the vendor sent it; never less than a day.
  const minimum = DateTime.now().plus({ days: 1 })
  const expiresAt = quote.expiresAt && quote.expiresAt > minimum ? quote.expiresAt : minimum
  await completeSend(quote, project, expiresAt, moderatorUserId)
}

/** A moderator blocked a held quote's text: it goes back to the vendor as a draft. */
export async function returnHeldQuoteToDraft(quote: Quote) {
  if (quote.status !== 'needs_review' || quote.reviewReason !== 'moderation') return
  quote.merge({ status: 'draft', reviewReason: 'moderation_blocked', expiresAt: null })
  await quote.save()
  await supersedeOpenCases({ type: 'quote', id: quote.id })
}

/* ------------------------------------------------------------------------ */
/* Expiry                                                                     */
/* ------------------------------------------------------------------------ */

/**
 * Hourly: sent manual quotes past their expiry become `rejected` /
 * `abandoned`, with a note in the thread. Overlap-safe: each update is
 * conditional on the quote still being `sent`.
 */
export async function expireManualQuotes(now = DateTime.now()): Promise<number> {
  const due = await Quote.query()
    .where('status', 'sent')
    .whereNotNull('vendorId')
    .whereNotNull('expiresAt')
    .where('expiresAt', '<=', now.toSQL()!)
    .preload('project')
  let expired = 0
  for (const quote of due) {
    const updated = await Quote.query().where('id', quote.id).where('status', 'sent').update({
      status: 'rejected',
      rejection_reason: 'abandoned',
      rejected_at: now.toSQL(),
      updated_at: now.toSQL(),
    })
    if ((Number(Array.isArray(updated) ? updated[0] : updated) || 0) === 0) continue
    expired++
    if (quote.project && quote.project.status === 'quoted') {
      quote.project.status = 'draft'
      await quote.project.save()
    }
    if (quote.project) {
      await postQuoteMessage(
        quote.project,
        quote,
        `Quote #${quote.revision} expired. Ask the manufacturer for an updated quote if you still need it.`
      )
    }
  }
  return expired
}

/* ------------------------------------------------------------------------ */
/* The customer's side (Step 4)                                               */
/* ------------------------------------------------------------------------ */

/** Stripe Tax's product tax code for shipping charges. */
export const SHIPPING_TAX_CODE = 'txcd_92010001'

/** Postal codes compared loosely: case, spaces and dashes ignored; US ZIP+4 by its first 5 digits. */
export function normalizePostalCode(country: string, postalCode: string): string {
  const compact = postalCode.toUpperCase().replace(/[\s-]/g, '')
  return country.toUpperCase() === 'US' ? compact.slice(0, 5) : compact
}

/** Whether a shipping address is where the vendor priced shipping to. Pure. */
export function addressMatchesQuote(
  quote: Pick<Quote, 'quotedDestinationCountry' | 'quotedDestinationPostalCode'>,
  address: { country: string; postalCode: string }
): boolean {
  if (!quote.quotedDestinationCountry) return true
  if (address.country.toUpperCase() !== quote.quotedDestinationCountry.toUpperCase()) return false
  if (!quote.quotedDestinationPostalCode) return true
  return (
    normalizePostalCode(address.country, address.postalCode) ===
    normalizePostalCode(quote.quotedDestinationCountry, quote.quotedDestinationPostalCode)
  )
}

/** A sent quote the customer can still act on (not superseded, declined or past its expiry). */
function assertOpenForCustomer(quote: Quote) {
  if (quote.status !== 'sent') {
    throw new ManualQuoteError(
      quote.status === 'rejected' && quote.rejectionReason === 'superseded'
        ? 'The manufacturer has replaced this quote - see the latest one.'
        : 'This quote is no longer open.',
      409
    )
  }
  if (quote.expiresAt && quote.expiresAt <= DateTime.now()) {
    throw new ManualQuoteError('This quote has expired - ask the manufacturer for a new one.', 409)
  }
}

export type ManualAddressInput =
  | { mode: 'existing'; addressUuid: string }
  | {
      mode: 'new'
      recipientName: string
      line1: string
      line2?: string | null
      city: string
      state?: string | null
      postalCode: string
      label?: string | null
    }

/**
 * Sets the shipping address on a sent manual quote and computes its tax on
 * the vendor's lines (shipping lines with the shipping tax code). The
 * address must be in the quoted country, and in the quoted postal code where
 * the vendor gave one - otherwise the vendor has to re-quote. Updates the
 * quote in place: its price lines are the vendor's and don't change, and a
 * new revision here would race the vendor's own revisions. There's no
 * production-time tier or platform shipping method; those stay null.
 */
export async function configureManualQuote(
  project: Project,
  quote: Quote,
  input: { address: ManualAddressInput; destinationCountry?: string | null }
): Promise<Quote> {
  assertOpenForCustomer(quote)
  const country = quote.quotedDestinationCountry ?? input.destinationCountry?.toUpperCase()
  if (!country) {
    throw new ManualQuoteError('This quote has no destination country.', 409)
  }
  if (input.destinationCountry && input.destinationCountry.toUpperCase() !== country) {
    throw new ManualQuoteError(
      `This quote was priced for shipping to ${country} - ask the manufacturer to re-quote for this address.`
    )
  }

  let existing: Address | null = null
  let destination: {
    line1: string
    line2: string | null
    city: string
    state: string | null
    postalCode: string
  }
  if (input.address.mode === 'existing') {
    existing = await Address.query()
      .where('uuid', input.address.addressUuid)
      .where('ownerType', 'customer')
      .where('customerId', project.customerId ?? -1)
      .whereNull('archivedAt')
      .first()
    if (!existing) {
      throw new ManualQuoteError(`Address ${input.address.addressUuid} not found`)
    }
    if (existing.country.toUpperCase() !== country) {
      throw new ManualQuoteError(
        `This quote was priced for shipping to ${country} - ask the manufacturer to re-quote for this address.`
      )
    }
    destination = {
      line1: existing.line1,
      line2: existing.line2,
      city: existing.city,
      state: existing.state,
      postalCode: existing.postalCode,
    }
  } else {
    destination = {
      line1: input.address.line1,
      line2: input.address.line2 ?? null,
      city: input.address.city,
      state: input.address.state ?? null,
      postalCode: input.address.postalCode,
    }
  }

  if (!addressMatchesQuote(quote, { country, postalCode: destination.postalCode })) {
    throw new ManualQuoteError(
      'This quote was priced for shipping to a different postal code - ask the manufacturer to re-quote for this address.'
    )
  }

  await quote.load('items')
  const lineItems: TaxLineItem[] = quote.items
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((item, index) => ({
      description: `${item.lineKind} ${index + 1}`,
      amount: toCents(item.total) / 100,
      ...(item.lineKind === 'shipping' ? { taxCode: SHIPPING_TAX_CODE } : {}),
    }))
  const { calculationId, taxAmount } = await getTaxCalculator().calculate({
    destinationCountry: country,
    destinationAddress: destination,
    lineItems,
  })
  const taxCents = Math.round(taxAmount * 100)

  await db.transaction(async (trx) => {
    let addressId = existing?.id ?? null
    if (input.address.mode === 'new') {
      const created = await createAddress(
        {
          ownerType: 'customer',
          customerId: project.customerId ?? null,
          label: input.address.label ?? null,
          recipientName: input.address.recipientName,
          line1: destination.line1,
          line2: destination.line2,
          city: destination.city,
          state: destination.state,
          postalCode: destination.postalCode,
          country,
        },
        trx
      )
      addressId = created.id
    }
    // Re-checked under the lock: the vendor may have superseded it meanwhile.
    const locked = await Quote.query({ client: trx })
      .where('id', quote.id)
      .forUpdate()
      .firstOrFail()
    assertOpenForCustomer(locked)
    quote.useTransaction(trx)
    quote.merge({
      addressId,
      destinationCountry: country,
      shippingMethod: null,
      productionTimeBusinessDays: null,
      productionTimeFeeAmount: null,
      tax: fromCents(taxCents),
      total: fromCents(toCents(quote.subtotal) + toCents(quote.shippingFeeAmount) + taxCents),
      stripeTaxCalculationId: calculationId,
    })
    await quote.save()
  })
  return quote
}

/**
 * The customer turns a sent quote down. The thread gets a note, and the
 * optional reason is sent as the customer's own message - moderated like any
 * other, never posted unchecked as a system note. The project goes back to
 * draft, so the vendor can send a new revision.
 */
export async function declineManualQuote(
  project: Project,
  quote: Quote,
  reason?: string | null
): Promise<Quote> {
  if (quote.status !== 'sent') {
    throw new ManualQuoteError('Only an open quote can be declined.', 409)
  }
  const now = DateTime.now()
  await db.transaction(async (trx) => {
    const locked = await Quote.query({ client: trx })
      .where('id', quote.id)
      .forUpdate()
      .firstOrFail()
    if (locked.status !== 'sent') {
      throw new ManualQuoteError('Only an open quote can be declined.', 409)
    }
    quote.useTransaction(trx)
    quote.merge({ status: 'rejected', rejectionReason: 'declined', rejectedAt: now })
    await quote.save()
    project.useTransaction(trx)
    if (project.status === 'quoted') {
      project.status = 'draft'
      await project.save()
    }
  })

  await postQuoteMessage(project, quote, `The customer declined quote #${quote.revision}.`)
  if (reason?.trim() && project.conversationId) {
    try {
      const conversation = await Conversation.findOrFail(project.conversationId)
      const participant = await ConversationParticipant.query()
        .where('conversationId', conversation.id)
        .where('role', 'customer')
        .firstOrFail()
      await submitMessage({
        conversation,
        participant,
        body: reason.trim(),
        clientMessageId: `decline-${quote.uuid}`,
      })
    } catch (error) {
      // The decline stands; the reason is best effort (e.g. a closed thread).
      logger.warn(
        { quoteUuid: quote.uuid, error: String(error) },
        'Could not post the decline reason'
      )
    }
  }
  return quote
}

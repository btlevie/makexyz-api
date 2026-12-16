/**
 * Payout details carried over from the legacy app (docs/VENDOR_ONBOARDING.md
 * › Legacy payout accounts, and docs/plans/vendor_tax_and_agreement.md
 * section 6).
 *
 * 1. **Import, once:** `node ace legacy:import-payout-accounts <export.json>`
 *    fills `legacy_payout_accounts`, keyed by the vendor's email, before
 *    anyone is invited. Every Stripe account is confirmed with Stripe first:
 *    an account that isn't on our platform can't be looked up, so only our
 *    own accounts get in. The PayPal email is stored only as a hint.
 * 2. **Claim:** accepting a vendor invitation for that email copies the
 *    Stripe account onto the new vendor (invitation_service.ts), in the same
 *    transaction. The invitation was emailed to that address, so accepting it
 *    proves the vendor owns the mailbox the details were registered to. An
 *    admin can claim a row for a vendor who signed up with another email.
 * 3. **PayPal:** never paid to the legacy address. The vendor signs in with
 *    PayPal as usual; if the verified email matches the legacy one, the row
 *    is marked confirmed (completePaypalConnect).
 *
 * The server won't start until the import has run - assertLegacyPayoutImportDone,
 * preloaded by start/legacy_import_check.ts.
 */
import string from '@adonisjs/core/helpers/string'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import env from '#start/env'
import AuditEvent from '#models/audit_event'
import LegacyPayoutAccount from '#models/legacy_payout_account'
import Vendor from '#models/vendor'
import { normalizeEmail } from '#services/invitation_service'
import { getStripeConnectClient, type StripeAccountDetails } from '#services/stripe_connect_service'

/** One row of the export a developer produces from the legacy database. */
export type LegacyPayoutRow = {
  makerEmail: string
  stripeAccountId: string | null
  paypalEmail: string | null
  primaryMethod: 'stripe' | 'paypal' | null
}

export type LegacyPayoutImportSummary = {
  rows: number
  imported: number
  /** Rows not imported at all. `row` is 1-based, as in the file. */
  skipped: Array<{ row: number; email: string | null; reason: string }>
  /** Rows imported without their Stripe account (or PayPal email), and why. */
  dropped: Array<{ row: number; email: string; part: 'stripe' | 'paypal'; reason: string }>
}

export class LegacyPayoutImportAlreadyRunError extends Error {
  constructor() {
    super(
      'legacy_payout_accounts already has rows - the import runs once. Link anyone missed with POST /v1/admin/vendors/:uuid/legacy-payout-account'
    )
    this.name = 'LegacyPayoutImportAlreadyRunError'
  }
}

export class LegacyPayoutLinkError extends Error {
  constructor(
    message: string,
    readonly status: 404 | 409
  ) {
    super(message)
    this.name = 'LegacyPayoutLinkError'
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validEmail(value: unknown): value is string {
  return typeof value === 'string' && EMAIL_PATTERN.test(value.trim())
}

/** `s•••@example.com` - enough for the vendor to recognise, without showing the address. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!domain) return '•••'
  return `${local.slice(0, 1)}•••@${domain}`
}

/**
 * Imports the export. Refuses to run if the table already has rows. All
 * Stripe lookups happen first; then every row goes in one transaction, so a
 * failed run leaves the table empty and can be run again. Never contacts
 * vendors.
 */
export async function importLegacyPayoutAccounts(
  rows: LegacyPayoutRow[],
  now: DateTime = DateTime.now()
): Promise<LegacyPayoutImportSummary> {
  if (await LegacyPayoutAccount.query().first()) {
    throw new LegacyPayoutImportAlreadyRunError()
  }

  const summary: LegacyPayoutImportSummary = {
    rows: rows.length,
    imported: 0,
    skipped: [],
    dropped: [],
  }
  const client = getStripeConnectClient()
  const seenEmails = new Set<string>()
  const seenStripe = new Set<string>()
  const prepared: Array<Partial<LegacyPayoutAccount>> = []

  for (const [index, raw] of rows.entries()) {
    const row = index + 1
    if (!raw || !validEmail(raw.makerEmail)) {
      summary.skipped.push({ row, email: raw?.makerEmail ?? null, reason: 'invalid makerEmail' })
      continue
    }
    const email = normalizeEmail(raw.makerEmail)
    if (seenEmails.has(email)) {
      summary.skipped.push({ row, email, reason: 'email already in the file' })
      continue
    }
    const stripeAccountId = raw.stripeAccountId?.trim() || null
    if (stripeAccountId && seenStripe.has(stripeAccountId)) {
      summary.skipped.push({ row, email, reason: 'Stripe account already in the file' })
      continue
    }

    let stripe: StripeAccountDetails | null = null
    if (stripeAccountId) {
      try {
        stripe = await client.retrieveAccount(stripeAccountId)
        if (!stripe.hasTransfers) {
          summary.dropped.push({
            row,
            email,
            part: 'stripe',
            reason: `${stripeAccountId} has no transfers capability`,
          })
          stripe = null
        }
      } catch (error) {
        // Not on our platform, deleted, or a typo - never trusted.
        summary.dropped.push({
          row,
          email,
          part: 'stripe',
          reason: `${stripeAccountId} could not be retrieved from Stripe: ${(error as Error).message}`,
        })
      }
    }

    let paypalEmail: string | null = null
    if (raw.paypalEmail) {
      if (validEmail(raw.paypalEmail)) {
        paypalEmail = raw.paypalEmail.trim()
      } else {
        summary.dropped.push({ row, email, part: 'paypal', reason: 'invalid paypalEmail' })
      }
    }

    if (!stripe && !paypalEmail) {
      summary.skipped.push({ row, email, reason: 'no usable payout details' })
      continue
    }

    seenEmails.add(email)
    if (stripe) seenStripe.add(stripeAccountId!)
    const primaryMethod =
      raw.primaryMethod === 'stripe' || raw.primaryMethod === 'paypal' ? raw.primaryMethod : null
    prepared.push({
      uuid: string.uuid(),
      email,
      stripeAccountId: stripe ? stripeAccountId : null,
      stripeAccountType: stripe?.type ?? null,
      stripeCountry: stripe?.country?.toUpperCase() ?? null,
      stripePayoutsEnabled: stripe?.payoutsEnabled ?? false,
      stripeVerifiedAt: stripe ? now : null,
      paypalEmail,
      primaryMethod,
    })
  }

  await db.transaction(async (trx) => {
    // Re-checked under the transaction, so two runs at once can't both insert.
    if (await LegacyPayoutAccount.query({ client: trx }).forUpdate().first()) {
      throw new LegacyPayoutImportAlreadyRunError()
    }
    for (const attributes of prepared) {
      await LegacyPayoutAccount.create(attributes, { client: trx })
    }
  })
  summary.imported = prepared.length
  return summary
}

/** The unclaimed row for this email, if any - what an invitation to it would link. */
export async function unclaimedLegacyPayout(
  email: string,
  trx?: TransactionClientContract
): Promise<LegacyPayoutAccount | null> {
  const query = LegacyPayoutAccount.query(trx ? { client: trx } : {})
    .where('email', normalizeEmail(email))
    .whereNull('vendorId')
  if (trx) query.forUpdate()
  return query.first()
}

/** The row claimed by this vendor, if any. */
export function claimedLegacyPayout(vendorId: number): Promise<LegacyPayoutAccount | null> {
  return LegacyPayoutAccount.query().where('vendorId', vendorId).first()
}

/** What's on file for an admin or the invite page - never the account id or address. */
export function payoutAccountOnFile(
  row: LegacyPayoutAccount | null
): { stripe: boolean; paypal: boolean } | null {
  if (!row) return null
  return { stripe: !!row.stripeAccountId, paypal: !!row.paypalEmail }
}

/**
 * Copies `row` onto `vendor` and marks it claimed, inside the caller's
 * transaction.
 *
 * - Stripe: the account is set on the vendor (id, country, the payouts
 *   snapshot - re-read live when the vendor views their payout method).
 * - Active provider: Stripe when the legacy primary was Stripe, or there's
 *   Stripe and no PayPal. Left unset when the primary was PayPal: nothing is
 *   paid until the vendor signs in with PayPal or picks Stripe.
 */
export async function claimLegacyPayout(
  row: LegacyPayoutAccount,
  vendor: Vendor,
  trx: TransactionClientContract,
  actor: { userId: number | null; source: 'legacy_import' | 'admin' }
): Promise<void> {
  const now = DateTime.now()
  if (row.stripeAccountId) {
    const stripeFirst =
      row.primaryMethod === 'stripe' || (row.primaryMethod !== 'paypal' && !row.paypalEmail)
    vendor.merge({
      stripeAccountId: row.stripeAccountId,
      stripeAccountCountry: row.stripeCountry ?? 'US',
      stripePayoutsEnabled: row.stripePayoutsEnabled,
      ...(stripeFirst ? { payoutProvider: 'stripe' as const } : {}),
    })
    await vendor.useTransaction(trx).save()
  }

  row.merge({ vendorId: vendor.id, claimedAt: now })
  await row.useTransaction(trx).save()

  await AuditEvent.create(
    {
      entityType: 'vendor',
      entityId: vendor.id,
      eventType: 'updated',
      userId: actor.userId,
      payload: {
        action: 'payout_account_linked',
        source: actor.source,
        legacyPayoutAccountUuid: row.uuid,
        email: row.email,
        stripe: !!row.stripeAccountId,
        paypalHint: !!row.paypalEmail,
        payoutProvider: vendor.payoutProvider,
      },
    },
    { client: trx }
  )
}

/**
 * Claims the unclaimed row for `email`, if there is one - called from
 * acceptInvitation with the invitation's email, in its transaction.
 */
export async function claimLegacyPayoutForInvitation(
  email: string,
  vendor: Vendor,
  userId: number,
  trx: TransactionClientContract
): Promise<boolean> {
  const row = await unclaimedLegacyPayout(email, trx)
  if (!row) return false
  await claimLegacyPayout(row, vendor, trx, { userId, source: 'legacy_import' })
  return true
}

/**
 * Admin: links the row for `email` to a vendor who accepted their invitation
 * with a different email. Refuses a row that's claimed, or a vendor that
 * already has a payout account or a claimed row.
 */
export async function linkLegacyPayoutByAdmin(
  vendor: Vendor,
  email: string,
  adminUserId: number
): Promise<LegacyPayoutAccount> {
  return db.transaction(async (trx) => {
    const locked = await Vendor.query({ client: trx })
      .where('id', vendor.id)
      .forUpdate()
      .firstOrFail()
    const row = await LegacyPayoutAccount.query({ client: trx })
      .where('email', normalizeEmail(email))
      .forUpdate()
      .first()
    if (!row) {
      throw new LegacyPayoutLinkError('No legacy payout account with that email', 404)
    }
    if (row.vendorId !== null) {
      throw new LegacyPayoutLinkError('That legacy payout account is already linked', 409)
    }
    if (locked.stripeAccountId || locked.paypalPayerId) {
      throw new LegacyPayoutLinkError('This vendor already has a payout account', 409)
    }
    if (await LegacyPayoutAccount.query({ client: trx }).where('vendorId', locked.id).first()) {
      throw new LegacyPayoutLinkError('This vendor already has a legacy payout account linked', 409)
    }
    await claimLegacyPayout(row, locked, trx, { userId: adminUserId, source: 'admin' })
    return row
  })
}

/**
 * After a successful Log in with PayPal: if the vendor has a claimed legacy
 * row with a PayPal email, record whether the verified account matches it.
 * A mismatch still leaves the verified account connected - it's theirs.
 */
export async function confirmLegacyPaypal(
  vendor: Vendor,
  verifiedEmail: string | null
): Promise<void> {
  const row = await claimedLegacyPayout(vendor.id)
  if (!row?.paypalEmail) return
  const matches =
    !!verifiedEmail && normalizeEmail(verifiedEmail) === normalizeEmail(row.paypalEmail)
  if (matches && !row.paypalConfirmedAt) {
    row.paypalConfirmedAt = DateTime.now()
    await row.save()
  }
  await AuditEvent.create({
    entityType: 'vendor',
    entityId: vendor.id,
    eventType: 'updated',
    userId: vendor.userId,
    payload: {
      action: matches ? 'legacy_paypal_confirmed' : 'legacy_paypal_mismatch',
      legacyPayoutAccountUuid: row.uuid,
    },
  })
}

/**
 * Whether the server must refuse to start until the import has run:
 * LEGACY_PAYOUT_IMPORT_REQUIRED, or production when it's unset.
 */
export function legacyPayoutImportRequired(): boolean {
  // Validated as a boolean at boot; compared as a string too, since a value
  // set at runtime (env.set) skips that validation.
  const configured: unknown = env.get('LEGACY_PAYOUT_IMPORT_REQUIRED')
  if (configured === undefined || configured === '') return app.inProduction
  return configured === true || configured === 'true'
}

/**
 * Fails boot while legacy_payout_accounts is empty (where required). The
 * import runs once and inserts everything in one transaction, so an empty
 * table means it hasn't run - or every row was skipped, which almost
 * certainly means a bad export.
 */
export async function assertLegacyPayoutImportDone(): Promise<void> {
  if (!legacyPayoutImportRequired()) return
  if (await LegacyPayoutAccount.query().first()) return
  throw new Error(
    "The legacy payout import hasn't run. Run `node ace legacy:import-payout-accounts <export.json>` before starting the server (or set LEGACY_PAYOUT_IMPORT_REQUIRED=false)."
  )
}

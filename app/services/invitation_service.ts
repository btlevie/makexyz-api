/**
 * Admin invitations: how every vendor and admin comes into existence. See
 * docs/VENDOR_ONBOARDING.md for the full flow.
 *
 * Identity comes from records (identity_service.ts), so an invitation adds a
 * record - a Vendor row for a vendor invite, an Admin row for an admin
 * invite - to an account:
 *
 * - No account with the email yet: accepting creates the user with the
 *   password they choose - so users.password is never null and there are no
 *   half-created accounts. Until then the invitation row holds the email and
 *   what it's for (`role`).
 * - An existing account (e.g. a customer becoming a vendor too): accepting
 *   attaches the record to it. The invitee must be signed in as that account
 *   - the signed link proves the mailbox, the session proves the account, the
 *   same double proof as guest claims - and no password is set or changed.
 *
 * Links are AdonisJS signed URLs over the invitation uuid (no email or other
 * personal data in the URL). The signature proves the link came from us and
 * hasn't expired; single use and revocation come from the invitation row's
 * own state, which both the show and accept endpoints check - signed URLs are
 * stateless and can't be revoked on their own.
 */
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import string from '@adonisjs/core/helpers/string'
import { signedUrlFor } from '@adonisjs/core/services/url_builder'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import env from '#start/env'
import InvitationNotification from '#mails/invitation_notification'
import AuditEvent from '#models/audit_event'
import Invitation, { type InvitationStatus } from '#models/invitation'
import Admin from '#models/admin'
import User from '#models/user'
import Vendor from '#models/vendor'
import { AccountSuspendedError } from '#services/identity_service'
import { claimLegacyPayoutForInvitation } from '#services/legacy_payout_account_service'

/** How long an invitation (and each link issued for it) stays valid. */
const INVITATION_TTL_DAYS = 7

/**
 * The accept link handed back by the show endpoint. Short, since the page
 * that uses it has just been loaded - a page left open longer re-fetches.
 */
const ACCEPT_LINK_TTL = '1 hour'

/** Signature purpose for both invitation routes - request.hasValidSignature(INVITATION_SIGNATURE_PURPOSE). */
export const INVITATION_SIGNATURE_PURPOSE = 'invitation'

/** The email's account already has the record being invited for (a Vendor, or an active Admin). */
export class EmailInUseError extends Error {
  constructor(
    message: string,
    readonly vendorUuid: string | null
  ) {
    super(message)
    this.name = 'EmailInUseError'
  }
}

/** Accepting for an existing account needs a session as that account (401). */
export class InvitationSignInRequiredError extends Error {
  readonly code = 'sign_in_required'
  constructor() {
    super('Sign in to your existing account to accept this invitation')
    this.name = 'InvitationSignInRequiredError'
  }
}

/** Signed in, but as a different account than the invitation's email (403). */
export class InvitationWrongAccountError extends Error {
  constructor() {
    super('This invitation belongs to a different account')
    this.name = 'InvitationWrongAccountError'
  }
}

/** Admins sign in with Google on ADMIN_GOOGLE_DOMAIN, so an admin invite must be to that domain (422). */
export class AdminEmailDomainError extends Error {
  constructor(domain: string | null) {
    super(
      domain
        ? `Admin invitations must be to an @${domain} address`
        : 'Admin invitations are unavailable: ADMIN_GOOGLE_DOMAIN is not configured'
    )
    this.name = 'AdminEmailDomainError'
  }
}

/** An admin invite is accepted by Google sign-in on the admin portal, not the password page (409). */
export class AdminInvitationNeedsGoogleError extends Error {
  readonly code = 'admin_use_google'
  constructor() {
    super('Accept this invitation by signing in to the admin portal with Google')
    this.name = 'AdminInvitationNeedsGoogleError'
  }
}

/** The company Workspace domain admins sign in with (lowercased), or null if unset. */
export function adminEmailDomain(): string | null {
  const domain = env.get('ADMIN_GOOGLE_DOMAIN')
  return domain ? domain.trim().toLowerCase() : null
}

/** Whether `email` (already normalized) is on the admin Workspace domain. Unset domain = never. */
export function isAdminDomainEmail(email: string): boolean {
  const domain = adminEmailDomain()
  return !!domain && email.endsWith(`@${domain}`)
}

/** A new account needs a password (422). */
export class InvitationPasswordRequiredError extends Error {
  constructor() {
    super('Choose a password to create your account')
    this.name = 'InvitationPasswordRequiredError'
  }
}

export class InvitationNotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvitationNotFoundError'
  }
}

/** The invitation can't be used (or acted on) in its current status. */
export class InvitationNotPendingError extends Error {
  constructor(
    message: string,
    readonly status: InvitationStatus
  ) {
    super(message)
    this.name = 'InvitationNotPendingError'
  }
}

export type IssuedInvitation = {
  invitation: Invitation
  /** Whether the invitation email went out (sending is best-effort). */
  emailSent: boolean
  /**
   * The frontend invite page carrying the signed API link - only when the
   * email failed, so an admin can pass it on by hand rather than being stuck.
   */
  inviteUrl?: string
  /** The email already has an account - accepting attaches the record to it (sign-in, no password). */
  existingAccount: boolean
}

/** Emails are stored and compared trimmed + lowercased. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Case-insensitive, since pre-existing users.email values weren't normalized. */
export function findUserByEmail(email: string, trx?: TransactionClientContract) {
  return User.query(trx ? { client: trx } : {})
    .whereRaw('lower(email) = ?', [normalizeEmail(email)])
    .first()
}

/**
 * Refuses (EmailInUseError) only when the email's account already has what
 * the invitation would add: a Vendor row for a vendor invite, an active Admin
 * row for an admin invite. Any other existing account can be invited - the
 * record is attached on accept. Returns that account, or null.
 */
async function assertInvitable(
  email: string,
  role: Invitation['role'],
  trx?: TransactionClientContract
): Promise<User | null> {
  const existing = await findUserByEmail(email, trx)
  if (!existing) return null

  const client = trx ? { client: trx } : {}
  if (role === 'vendor') {
    const vendor = await Vendor.query(client).where('userId', existing.id).first()
    if (vendor) {
      throw new EmailInUseError(`${email} is already a vendor`, vendor.uuid)
    }
  } else {
    const admin = await Admin.query(client)
      .where('userId', existing.id)
      .whereNull('revokedAt')
      .first()
    if (admin) {
      throw new EmailInUseError(`${email} is already an admin`, null)
    }
  }
  return existing
}

/** The signed API path for viewing an invitation - what the invite page receives. */
export function signedShowPath(invitation: Invitation): string {
  return signedUrlFor(
    'auth.invitations.show',
    { uuid: invitation.uuid },
    { expiresIn: `${INVITATION_TTL_DAYS} days`, purpose: INVITATION_SIGNATURE_PURPOSE }
  )
}

/** The signed API path the invite page POSTs the password to. */
export function signedAcceptPath(invitation: Invitation): string {
  return signedUrlFor(
    'auth.invitations.accept',
    { uuid: invitation.uuid },
    { expiresIn: ACCEPT_LINK_TTL, purpose: INVITATION_SIGNATURE_PURPOSE }
  )
}

/** The frontend invite page (ACCOUNT_INVITE_URL), or null when it isn't configured (non-production only). */
function invitePage(): string | null {
  return env.get('ACCOUNT_INVITE_URL') || null
}

/**
 * `${ACCOUNT_INVITE_URL}?link=<signed show path>`. Falls back to the bare
 * signed path when ACCOUNT_INVITE_URL isn't configured (non-production only) -
 * fine to hand an admin in development, but never emailed (see
 * sendInvitationEmail): a mail client turns a path with no host into a dead
 * `http:///...` link.
 */
function inviteUrlFor(invitation: Invitation): string {
  const path = signedShowPath(invitation)
  const page = invitePage()
  return page ? `${page}?link=${encodeURIComponent(path)}` : path
}

async function audit(
  invitation: Invitation,
  eventType: 'created' | 'updated',
  userId: number | null,
  action: string,
  trx?: TransactionClientContract
) {
  await AuditEvent.create(
    {
      entityType: 'invitation',
      entityId: invitation.id,
      eventType,
      userId,
      payload: {
        action,
        invitationUuid: invitation.uuid,
        email: invitation.email,
        role: invitation.role,
      },
    },
    trx ? { client: trx } : {}
  )
}

/** Pushes the expiry out and hands back a fresh link - shared by create, resend and a repeated create. */
async function issue(invitation: Invitation): Promise<IssuedInvitation> {
  invitation.merge({
    expiresAt: DateTime.now().plus({ days: INVITATION_TTL_DAYS }),
    lastSentAt: DateTime.now(),
  })
  await invitation.save()

  const inviteUrl = inviteUrlFor(invitation)
  // A deleted (archived) account accepts like a new one (acceptInvitation).
  const found = await findUserByEmail(invitation.email)
  const existingAccount = !!found && !found.archivedAt

  const emailSent = await sendInvitationEmail(invitation, inviteUrl, existingAccount)
  return emailSent
    ? { invitation, emailSent, existingAccount }
    : { invitation, emailSent, existingAccount, inviteUrl }
}

/**
 * Where an admin invite's email points: the admin portal, where Google
 * sign-in accepts it (acceptAdminInvitationByGoogle) - the invite page
 * refuses admin invites.
 */
function adminPortalUrl(): string | null {
  return env.get('ADMIN_APP_URL')?.replace(/\/+$/, '') || null
}

/**
 * Emails the invitation. Best-effort like every other mail (see CLAUDE.md):
 * a failure is logged and reported back as `false`, never thrown, so the
 * invitation itself still stands and the admin can resend or share the link.
 */
async function sendInvitationEmail(
  invitation: Invitation,
  inviteUrl: string,
  existingAccount: boolean
): Promise<boolean> {
  const context = { invitationUuid: invitation.uuid, role: invitation.role }
  try {
    // Only ever email an absolute link: a missing page URL means no email,
    // and the admin gets the link back instead (emailSent: false).
    if (invitation.role === 'admin' && !adminPortalUrl()) {
      logger.warn(context, 'Not sending an admin invitation: ADMIN_APP_URL is not set')
      return false
    }
    if (invitation.role === 'vendor' && !invitePage()) {
      logger.warn(context, 'Not sending a vendor invitation: ACCOUNT_INVITE_URL is not set')
      return false
    }
    const actionUrl = invitation.role === 'admin' ? adminPortalUrl()! : inviteUrl
    await mail.send(
      new InvitationNotification(
        invitation.email,
        invitation.role,
        actionUrl,
        existingAccount,
        INVITATION_TTL_DAYS
      )
    )
    logger.info(context, 'Sent an invitation email')
    return true
  } catch (error) {
    logger.error({ ...context, error: String(error) }, 'Failed to send an invitation email')
    return false
  }
}

/**
 * Invites `email` as `role`. A pending invite for the same email and role is
 * re-issued rather than duplicated. An existing account is invited too (the
 * record is attached on accept) unless it already has that record
 * (EmailInUseError).
 */
export async function createInvitation(
  input: { email: string; role: Invitation['role'] },
  invitedBy: User
): Promise<IssuedInvitation & { created: boolean }> {
  const email = normalizeEmail(input.email)
  if (input.role === 'admin' && !isAdminDomainEmail(email)) {
    throw new AdminEmailDomainError(adminEmailDomain())
  }
  await assertInvitable(email, input.role)

  const pending = await Invitation.query()
    .where('email', email)
    .where('role', input.role)
    .whereNull('acceptedAt')
    .whereNull('revokedAt')
    .where('expiresAt', '>', DateTime.now().toSQL()!)
    .first()
  if (pending) {
    const issued = await issue(pending)
    await audit(pending, 'updated', invitedBy.id, 'resent')
    return { ...issued, created: false }
  }

  const invitation = await Invitation.create({
    uuid: string.uuid(),
    email,
    role: input.role,
    invitedById: invitedBy.id,
    expiresAt: DateTime.now().plus({ days: INVITATION_TTL_DAYS }),
  })
  await audit(invitation, 'created', invitedBy.id, 'invited')
  return { ...(await issue(invitation)), created: true }
}

/** Re-issues a pending or expired invitation with a fresh expiry and link. */
export async function resendInvitation(
  invitation: Invitation,
  admin: User
): Promise<IssuedInvitation> {
  if (invitation.status === 'accepted' || invitation.status === 'revoked') {
    throw new InvitationNotPendingError(
      `Invitation is already ${invitation.status}`,
      invitation.status
    )
  }
  const issued = await issue(invitation)
  await audit(invitation, 'updated', admin.id, 'resent')
  return issued
}

/** Revokes a pending or expired invitation - every link issued for it stops working. */
export async function revokeInvitation(invitation: Invitation, admin: User): Promise<Invitation> {
  if (invitation.status === 'accepted' || invitation.status === 'revoked') {
    throw new InvitationNotPendingError(
      `Invitation is already ${invitation.status}`,
      invitation.status
    )
  }
  invitation.revokedAt = DateTime.now()
  await invitation.save()
  await audit(invitation, 'updated', admin.id, 'revoked')
  return invitation
}

/** The invitation behind a signed link, if it can still be accepted. */
export async function findPendingInvitation(uuid: string): Promise<Invitation> {
  const invitation = await Invitation.findBy('uuid', uuid)
  if (!invitation) {
    throw new InvitationNotFoundError('Invitation not found')
  }
  if (invitation.status !== 'pending') {
    throw new InvitationNotPendingError(`Invitation is ${invitation.status}`, invitation.status)
  }
  return invitation
}

/**
 * Accepts an invitation, all in one transaction (the row lock makes a
 * double-submit accept exactly once), with what it's for taken from the
 * invitation, never the request:
 *
 * - no account with the email: creates the user with `password`;
 * - an existing account: `signedInUser` must be that account
 *   (InvitationSignInRequiredError / InvitationWrongAccountError), not
 *   suspended, and no password is set;
 *
 * then adds the Vendor row (status 'onboarding') or Admin row (reactivating a
 * revoked one), marks the email verified - the link was emailed to it - and
 * marks the invitation accepted.
 */
export async function acceptInvitation(
  uuid: string,
  input: { password?: string | null; fullName?: string | null },
  signedInUser: User | null = null
): Promise<{ user: User; vendor: Vendor | null; admin: Admin | null; existingAccount: boolean }> {
  const result = await db.transaction(async (trx) => {
    const invitation = await Invitation.query({ client: trx })
      .where('uuid', uuid)
      .forUpdate()
      .first()
    if (!invitation) {
      throw new InvitationNotFoundError('Invitation not found')
    }
    if (invitation.status !== 'pending') {
      throw new InvitationNotPendingError(`Invitation is ${invitation.status}`, invitation.status)
    }

    // Re-checked here, not just at invite time - someone may have signed up
    // with this email, or been given the record another way, since.
    const found = await assertInvitable(invitation.email, invitation.role, trx)
    // A deleted (archived) account can't sign in, so it's accepted like a new
    // one - with a password - and brought back. The link proves the mailbox.
    const archived = found?.archivedAt ? found : null
    const existing = archived ? null : found

    let user: User
    if (archived) {
      if (!input.password) throw new InvitationPasswordRequiredError()
      user = archived
      user.useTransaction(trx)
      user.merge({
        archivedAt: null,
        password: input.password,
        fullName: input.fullName ?? user.fullName,
        emailVerifiedAt: user.emailVerifiedAt ?? DateTime.now(),
      })
      await user.save()
    } else if (existing) {
      if (!signedInUser) throw new InvitationSignInRequiredError()
      if (signedInUser.id !== existing.id) throw new InvitationWrongAccountError()
      if (existing.isSuspended) throw new AccountSuspendedError()
      user = existing
      if (!user.emailVerifiedAt) {
        user.emailVerifiedAt = DateTime.now()
        await user.useTransaction(trx).save()
      }
    } else {
      if (!input.password) throw new InvitationPasswordRequiredError()
      user = await User.create(
        {
          uuid: string.uuid(),
          email: invitation.email,
          password: input.password,
          fullName: input.fullName ?? null,
          // The invitation link was emailed to this address, so accepting it
          // already proves the account holder owns it.
          emailVerifiedAt: DateTime.now(),
        },
        { client: trx }
      )
    }

    let vendor: Vendor | null = null
    let admin: Admin | null = null
    if (invitation.role === 'vendor') {
      vendor = await Vendor.create(
        { uuid: string.uuid(), userId: user.id, status: 'onboarding' },
        { client: trx }
      )
      // Payout details from the legacy app registered to this email
      // (legacy_payout_account_service.ts). Accepting the emailed link proves
      // the mailbox, which is what those details were keyed to.
      await claimLegacyPayoutForInvitation(invitation.email, vendor, user.id, trx)
    } else {
      admin = await Admin.query({ client: trx }).where('userId', user.id).first()
      if (admin) {
        admin.revokedAt = null
        await admin.useTransaction(trx).save()
      } else {
        admin = await Admin.create({ uuid: string.uuid(), userId: user.id }, { client: trx })
      }
    }

    invitation.merge({ acceptedAt: DateTime.now(), acceptedUserId: user.id })
    await invitation.useTransaction(trx).save()
    await audit(
      invitation,
      'updated',
      user.id,
      existing ? 'accepted_existing_account' : 'accepted',
      trx
    )

    return { user, vendor, admin, existingAccount: !!existing }
  })

  // TODO(mail): welcome email to the new user - for a vendor, what the
  // onboarding checklist involves; optionally also let the inviting admin
  // know the invitation was accepted.

  return result
}

/**
 * Accepts the pending admin invitation for `email`, if there is one, on a
 * Google sign-in to the admin portal (admin_auth_controller.ts) - Google has
 * just proven the mailbox, which is what the emailed link proves on the
 * password page. An existing account gets the Admin row attached; a new one
 * is created with an unusable random password (admins sign in with Google;
 * the account can set a real password later through a reset if it ever needs
 * a customer or vendor side). Returns the user, or null when no pending
 * admin invitation exists for the email.
 */
export async function acceptAdminInvitationByGoogle(
  email: string,
  fullName: string | null
): Promise<User | null> {
  const normalized = normalizeEmail(email)
  if (!isAdminDomainEmail(normalized)) return null
  const invitation = await Invitation.query()
    .where('email', normalized)
    .where('role', 'admin')
    .whereNull('acceptedAt')
    .whereNull('revokedAt')
    .where('expiresAt', '>', DateTime.now().toSQL()!)
    .orderBy('id', 'desc')
    .first()
  if (!invitation) return null

  const existing = await findUserByEmail(normalized)
  const { user } = await acceptInvitation(
    invitation.uuid,
    { password: string.random(64), fullName },
    existing
  )
  return user
}

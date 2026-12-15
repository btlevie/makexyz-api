/**
 * Customer signup, verified before the account exists.
 *
 * `users.email` is unique, so an account created on an unchecked address
 * would let anyone take an email they don't own and lock its real owner out.
 * Signup therefore only stores a PendingSignup and emails a signed link; the
 * account is created - or an archived one reactivated - when that link is
 * opened (confirmSignup). Pending signups never reserve the address: several
 * may name the same email, and the first one confirmed wins.
 *
 * The signup response is the same whether or not the email is registered.
 * An address that already has an active account gets an "you already have
 * an account" email instead of a link, so only the mailbox owner learns that.
 *
 * Confirming proves the mailbox, so it also attaches everything a guest
 * placed under that email (mergeGuestCustomer) - no separate claim link -
 * plus the instant-quote project whose grant the signup request carried.
 * Same link shape as the other account links:
 * `${ACCOUNT_SIGNUP_CONFIRM_URL}?link=<signed API path>`.
 */
import string from '@adonisjs/core/helpers/string'
import hash from '@adonisjs/core/services/hash'
import logger from '@adonisjs/core/services/logger'
import { signedUrlFor } from '@adonisjs/core/services/url_builder'
import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import env from '#start/env'
import AccountExistsNotification from '#mails/account_exists_notification'
import SignupConfirmationNotification from '#mails/signup_confirmation_notification'
import Customer from '#models/customer'
import PendingSignup from '#models/pending_signup'
import Project from '#models/project'
import User from '#models/user'
import {
  claimProject,
  GuestClaimNotAllowedError,
  mergeGuestCustomer,
} from '#services/customer_claim_service'
import { findClaimableGuest } from '#services/guest_claim_service'
import { findUserByEmail, normalizeEmail } from '#services/invitation_service'

/** Signature purpose for the confirm route - request.hasValidSignature(SIGNUP_CONFIRMATION_SIGNATURE_PURPOSE). */
export const SIGNUP_CONFIRMATION_SIGNATURE_PURPOSE = 'signup_confirmation'

const SIGNUP_LINK_TTL_HOURS = 24

export class SignupLinkExpiredError extends Error {
  constructor() {
    super('This link is invalid or has expired')
    this.name = 'SignupLinkExpiredError'
  }
}

/** The email already has an active account - someone confirmed first, or it was registered since. */
export class AccountExistsError extends Error {
  constructor() {
    super('This email already has an account - sign in instead')
    this.name = 'AccountExistsError'
  }
}

export interface SignupDetails {
  firstName: string
  lastName: string
  email: string
  password: string
  /** The instant-quote project whose grant the signup request carried. */
  projectUuid?: string | null
}

/** The signed API path the confirmation page POSTs to. */
export function signedConfirmationPath(pending: PendingSignup): string {
  return signedUrlFor(
    'auth.signup_confirmations.confirm',
    { uuid: pending.uuid },
    {
      expiresIn: `${SIGNUP_LINK_TTL_HOURS} hours`,
      purpose: SIGNUP_CONFIRMATION_SIGNATURE_PURPOSE,
    }
  )
}

function confirmationUrlFor(pending: PendingSignup): string {
  const path = signedConfirmationPath(pending)
  const page = env.get('ACCOUNT_SIGNUP_CONFIRM_URL')
  return page ? `${page}?link=${encodeURIComponent(path)}` : path
}

/**
 * Records a pending signup and emails its confirmation link, or - when the
 * email already has an active account - emails that instead. Mail is
 * best-effort: a failure is logged, never thrown, and the caller's response
 * doesn't change either way.
 */
export async function startSignup(details: SignupDetails): Promise<void> {
  const email = normalizeEmail(details.email)

  const existing = await findUserByEmail(email)
  if (existing && !existing.archivedAt) {
    await sendBestEffort(
      () => mail.send(new AccountExistsNotification(email, env.get('ACCOUNT_LOGIN_URL') ?? null)),
      { userUuid: existing.uuid },
      'an account-exists notice'
    )
    return
  }

  const project = details.projectUuid ? await Project.findBy('uuid', details.projectUuid) : null
  const pending = await PendingSignup.create({
    uuid: string.uuid(),
    email,
    firstName: details.firstName,
    lastName: details.lastName,
    password: await hash.make(details.password),
    projectId: project?.id ?? null,
    expiresAt: DateTime.now().plus({ hours: SIGNUP_LINK_TTL_HOURS }),
  })

  await sendBestEffort(
    () => mail.send(new SignupConfirmationNotification(email, confirmationUrlFor(pending))),
    { pendingSignupUuid: pending.uuid },
    'a signup confirmation link'
  )
}

async function sendBestEffort(
  send: () => Promise<unknown>,
  context: Record<string, string>,
  what: string
) {
  try {
    await send()
    logger.info(context, `Sent ${what}`)
  } catch (error) {
    logger.error({ ...context, error: String(error) }, `Failed to send ${what}`)
  }
}

export interface ConfirmedSignup {
  user: User
  customer: Customer
  /** True when an archived account was brought back rather than a new one created. */
  reactivated: boolean
}

/**
 * Creates the account for a confirmed pending signup - or reactivates the
 * archived account that holds its email - then attaches the granted project
 * and any guest history under the email. Throws SignupLinkExpiredError for a
 * missing/expired pending signup and AccountExistsError when the email has an
 * active account. The caller has already checked the link's signature.
 */
export async function confirmSignup(pendingUuid: string): Promise<ConfirmedSignup> {
  const result = await db.transaction(async (trx) => {
    const pending = await PendingSignup.query({ client: trx })
      .where('uuid', pendingUuid)
      .forUpdate()
      .first()
    if (!pending || pending.expiresAt < DateTime.now()) {
      throw new SignupLinkExpiredError()
    }

    const fullName = `${pending.firstName} ${pending.lastName}`
    const existing = await findUserByEmail(pending.email, trx)
    if (existing) {
      // Lock it so two confirmations for one email can't both reactivate it.
      await User.query({ client: trx }).where('id', existing.id).forUpdate().first()
    }
    if (existing && !existing.archivedAt) {
      throw new AccountExistsError()
    }

    let user: User
    let reactivated = false
    if (existing) {
      user = existing
      user.useTransaction(trx)
      user.merge({ archivedAt: null, fullName, emailVerifiedAt: DateTime.now() })
      await user.save()
      reactivated = true
    } else {
      // The password is set (already hashed) below - a throwaway one here,
      // since the model's hook hashes whatever password it is given.
      user = await User.create(
        {
          uuid: string.uuid(),
          email: pending.email,
          fullName,
          password: string.random(32),
          emailVerifiedAt: DateTime.now(),
        },
        { client: trx }
      )
    }
    // Written past the model so the stored hash isn't hashed again.
    await User.query({ client: trx }).where('id', user.id).update({ password: pending.password })

    let customer = await Customer.query({ client: trx })
      .where('userId', user.id)
      .orderBy('id', 'desc')
      .first()
    if (customer) {
      customer.useTransaction(trx)
      customer.merge({ archivedAt: null, firstName: pending.firstName, lastName: pending.lastName })
      await customer.save()
    } else {
      customer = await Customer.create(
        {
          uuid: string.uuid(),
          userId: user.id,
          firstName: pending.firstName,
          lastName: pending.lastName,
        },
        { client: trx }
      )
    }

    if (pending.projectId) {
      const project = await Project.query({ client: trx }).where('id', pending.projectId).first()
      if (project) {
        try {
          await claimProject(project, customer, trx)
        } catch (error) {
          // The grant proved the browser, not the account - an owned project
          // never moves. The signup still succeeds.
          if (!(error instanceof GuestClaimNotAllowedError)) throw error
          logger.warn(
            { projectUuid: project.uuid, customerUuid: customer.uuid },
            'Signup grant named a project owned by another account'
          )
        }
      }
    }

    await PendingSignup.query({ client: trx }).where('email', pending.email).delete()
    // Fresh copy - the instance above holds the throwaway password.
    const saved = await User.query({ client: trx }).where('id', user.id).firstOrFail()
    return { user: saved, customer, reactivated }
  })

  // The link was emailed to this address, so the mailbox is proven: guest
  // work under it follows the account straight away.
  const guest = await findClaimableGuest(result.user.email)
  if (guest) {
    try {
      await mergeGuestCustomer(guest, result.customer)
    } catch (error) {
      if (!(error instanceof GuestClaimNotAllowedError)) throw error
    }
  }

  return result
}

import type { HttpContext } from '@adonisjs/core/http'
import { unclaimedLegacyPayout } from '#services/legacy_payout_account_service'
import PublicInvitationTransformer from '#transformers/public_invitation_transformer'
import UserTransformer from '#transformers/user_transformer'
import { acceptInvitationValidator } from '#validators/invitation'
import {
  acceptInvitation,
  AdminInvitationNeedsGoogleError,
  EmailInUseError,
  findPendingInvitation,
  findUserByEmail,
  INVITATION_SIGNATURE_PURPOSE,
  InvitationNotFoundError,
  InvitationNotPendingError,
  InvitationPasswordRequiredError,
  InvitationSignInRequiredError,
  InvitationWrongAccountError,
  signedAcceptPath,
} from '#services/invitation_service'
import { AccountSuspendedError, forgetIdentity, setActiveRole } from '#services/identity_service'

/**
 * The invitee's side of an invitation - public, authorized by the signed URL
 * the admin shared (see invitation_service.ts and docs/VENDOR_ONBOARDING.md).
 */
export default class InvitationsController {
  /**
   * Prefills the invite page: email (read-only), role, the signed URL to
   * accept at, and whether the email already has an account (then the page
   * asks them to sign in and accept, rather than choose a password).
   */
  async show({ request, params, response, serialize }: HttpContext) {
    if (!request.hasValidSignature(INVITATION_SIGNATURE_PURPOSE)) {
      return response.forbidden({ error: 'This invitation link is invalid or has expired' })
    }

    try {
      const invitation = await findPendingInvitation(params.uuid)
      // A deleted (archived) account accepts like a new one (invitation_service.ts).
      const found = await findUserByEmail(invitation.email)
      const existingAccount = !!found && !found.archivedAt
      const payoutAccountOnFile =
        invitation.role === 'vendor' && !!(await unclaimedLegacyPayout(invitation.email))
      return await serialize(
        PublicInvitationTransformer.transform(
          invitation,
          signedAcceptPath(invitation),
          existingAccount,
          payoutAccountOnFile
        )
      )
    } catch (error) {
      return this.handleError(error, response)
    }
  }

  /**
   * Accepts the invitation (what it's for comes from the invitation, never
   * the request). A new invitee's account is created and logged in on the web
   * guard, same as AccessTokensController#store; an existing account must
   * already be signed in, and gets the record attached. A vendor invite
   * starts the session in the vendor role.
   */
  async accept(ctx: HttpContext) {
    const { request, params, response, serialize, auth } = ctx
    if (!request.hasValidSignature(INVITATION_SIGNATURE_PURPOSE)) {
      return response.forbidden({ error: 'This invitation link is invalid or has expired' })
    }

    const { fullName, password } = await request.validateUsing(acceptInvitationValidator)

    try {
      // Admin invites are accepted by Google sign-in on the admin portal
      // (admin_auth_controller.ts), never with a password here.
      const pending = await findPendingInvitation(params.uuid)
      if (pending.role === 'admin') {
        throw new AdminInvitationNeedsGoogleError()
      }

      const { user, vendor, existingAccount } = await acceptInvitation(
        params.uuid,
        { fullName, password },
        auth.user ?? null
      )
      if (!existingAccount) {
        await auth.use('web').login(user)
      }
      forgetIdentity(ctx)
      // A vendor invite lands in the vendor role; an admin invite leaves an
      // existing session's role alone (admin isn't a role).
      if (vendor) {
        await setActiveRole(ctx, 'vendor')
      } else if (!existingAccount) {
        await setActiveRole(ctx)
      }
      return await serialize({ user: UserTransformer.transform(user, ctx) })
    } catch (error) {
      return this.handleError(error, response)
    }
  }

  private handleError(error: unknown, response: HttpContext['response']) {
    if (error instanceof InvitationNotFoundError) {
      return response.notFound({ error: error.message })
    }
    if (error instanceof InvitationNotPendingError) {
      return response.gone({ error: error.message, reason: error.status })
    }
    if (error instanceof EmailInUseError) {
      return response.conflict({ error: error.message })
    }
    if (error instanceof AdminInvitationNeedsGoogleError) {
      return response.conflict({ error: error.message, code: error.code })
    }
    if (error instanceof InvitationSignInRequiredError) {
      return response.unauthorized({ error: error.message, code: error.code })
    }
    if (error instanceof InvitationWrongAccountError) {
      return response.forbidden({ error: error.message })
    }
    if (error instanceof AccountSuspendedError) {
      return response.forbidden({ error: error.message, code: error.code })
    }
    if (error instanceof InvitationPasswordRequiredError) {
      return response.unprocessableEntity({ error: error.message })
    }
    throw error
  }
}

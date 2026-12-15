import type { HttpContext } from '@adonisjs/core/http'
import Customer from '#models/customer'
import { GuestClaimNotAllowedError, mergeGuestCustomer } from '#services/customer_claim_service'
import { markEmailVerified } from '#services/email_verification_service'
import { GUEST_CLAIM_SIGNATURE_PURPOSE, sendGuestClaimEmail } from '#services/guest_claim_service'
import { normalizeEmail } from '#services/invitation_service'
import {
  AccountSuspendedError,
  ensureCustomerFor,
  forgetIdentity,
} from '#services/identity_service'

/**
 * Linking a signed-in customer's earlier guest quotes/orders to their account,
 * via a signed link emailed to the guest's address (see guest_claim_service.ts
 * and customer_claim_service.ts).
 */
export default class GuestClaimsController {
  /**
   * (Re)sends the claim link for the signed-in customer's email. Always 202 -
   * the response never reveals whether that email has guest history.
   */
  async store({ auth, response, serialize }: HttpContext) {
    // Either role (start/routes.ts) - any account may hold guest history.
    const user = auth.getUserOrFail()
    if (!user.isSuspended) {
      await sendGuestClaimEmail(user)
    }

    response.status(202)
    return await serialize({
      message: 'If there are earlier quotes or orders under your email, a link has been sent to it',
    })
  }

  /**
   * Merges the guest customer into the signed-in account. Requires both the
   * signed link (proves the email) and being signed in as the user it was
   * issued to - so a link opened in someone else's browser can't move a
   * victim's orders into an attacker's account.
   */
  async confirm(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    const user = auth.getUserOrFail()
    if (!request.hasValidSignature(GUEST_CLAIM_SIGNATURE_PURPOSE)) {
      return response.forbidden({ error: 'This link is invalid or has expired' })
    }
    if (params.userUuid !== user.uuid) {
      return response.forbidden({ error: 'This link belongs to a different account' })
    }
    if (user.isSuspended) {
      return response.forbidden({
        error: new AccountSuspendedError().message,
        code: 'account_suspended',
      })
    }

    const guest = await Customer.findBy('uuid', params.customerUuid)
    if (!guest || guest.userId) {
      return response.notFound({ error: 'Nothing left to link - it may already be linked' })
    }
    if (guest.email !== normalizeEmail(user.email)) {
      return response.forbidden({ error: 'This link belongs to a different account' })
    }

    // The link was emailed to this address and opened by this account, which
    // proves the mailbox as well as an email-verification link does.
    await markEmailVerified(user)

    // Brings back an archived (deleted) customer side rather than making a
    // second one - see identity_service.ts#ensureCustomerFor.
    const customer = await ensureCustomerFor(user)
    forgetIdentity(ctx)

    try {
      const result = await mergeGuestCustomer(guest, customer)
      return await serialize(result)
    } catch (error) {
      if (error instanceof GuestClaimNotAllowedError) {
        return response.notFound({ error: 'Nothing left to link - it may already be linked' })
      }
      throw error
    }
  }
}

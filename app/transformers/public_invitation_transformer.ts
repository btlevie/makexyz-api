import { BaseTransformer } from '@adonisjs/core/transformers'
import type Invitation from '#models/invitation'

/**
 * What the invitee's page sees: enough to prefill (and lock) the form, plus
 * the signed URL to POST the password to. Nothing about who invited them.
 * `existingAccount` tells the page to ask the invitee to sign in and accept
 * (no password) instead of creating an account. `payoutAccountOnFile` says
 * payout details from the legacy app will be linked on acceptance - never
 * which account or address.
 */
export default class PublicInvitationTransformer extends BaseTransformer<Invitation> {
  constructor(
    invitation: Invitation,
    private acceptUrl: string,
    private existingAccount = false,
    private payoutAccountOnFile = false
  ) {
    super(invitation)
  }

  toObject() {
    return {
      invitation: {
        uuid: this.resource.uuid,
        email: this.resource.email,
        role: this.resource.role,
        expiresAt: this.resource.expiresAt,
      },
      acceptUrl: this.acceptUrl,
      existingAccount: this.existingAccount,
      payoutAccountOnFile: this.payoutAccountOnFile,
    }
  }
}

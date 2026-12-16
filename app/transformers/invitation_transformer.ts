import { BaseTransformer } from '@adonisjs/core/transformers'
import type Invitation from '#models/invitation'
import { payoutAccountOnFile, unclaimedLegacyPayout } from '#services/legacy_payout_account_service'

/** The admin view of an invitation - see public_invitation_transformer.ts for what the invitee sees. */
export default class InvitationTransformer extends BaseTransformer<Invitation> {
  async toObject() {
    const invitation = this.resource
    await invitation.load('invitedBy')
    // Legacy payout details that accepting will link (Stripe, PayPal or both),
    // so staff can see who'll be linked before inviting. Only while the
    // invitation can still be accepted - afterwards it's on the vendor.
    const onFile =
      invitation.role === 'vendor' && invitation.status === 'pending'
        ? payoutAccountOnFile(await unclaimedLegacyPayout(invitation.email))
        : null
    return {
      uuid: invitation.uuid,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      lastSentAt: invitation.lastSentAt,
      acceptedAt: invitation.acceptedAt,
      revokedAt: invitation.revokedAt,
      createdAt: invitation.createdAt,
      payoutAccountOnFile: onFile,
      invitedBy: invitation.invitedBy
        ? {
            uuid: invitation.invitedBy.uuid,
            fullName: invitation.invitedBy.fullName,
            email: invitation.invitedBy.email,
          }
        : null,
    }
  }
}

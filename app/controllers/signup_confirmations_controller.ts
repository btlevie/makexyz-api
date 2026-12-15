import type { HttpContext } from '@adonisjs/core/http'
import UserTransformer from '#transformers/user_transformer'
import { clearAdminAuth, setActiveRole } from '#services/identity_service'
import {
  AccountExistsError,
  confirmSignup,
  SIGNUP_CONFIRMATION_SIGNATURE_PURPOSE,
  SignupLinkExpiredError,
} from '#services/signup_service'

/**
 * Finishing a customer signup from the link emailed to the address (see
 * signup_service.ts). Public: the signed link is the proof, the way a
 * password-reset link is - whoever opens it owns the mailbox. Opening it
 * signs that browser in as the new (or reactivated) account.
 */
export default class SignupConfirmationsController {
  async confirm(ctx: HttpContext) {
    const { auth, params, request, response, serialize } = ctx
    if (!request.hasValidSignature(SIGNUP_CONFIRMATION_SIGNATURE_PURPOSE)) {
      return response.forbidden({ error: 'This link is invalid or has expired' })
    }

    try {
      const { user, reactivated } = await confirmSignup(params.uuid)
      await auth.use('web').login(user)
      clearAdminAuth(ctx)
      await setActiveRole(ctx, 'customer')
      return await serialize({ user: UserTransformer.transform(user, ctx), reactivated })
    } catch (error) {
      if (error instanceof SignupLinkExpiredError) {
        return response.forbidden({ error: error.message })
      }
      if (error instanceof AccountExistsError) {
        return response.conflict({ error: error.message, code: 'account_exists' })
      }
      throw error
    }
  }
}

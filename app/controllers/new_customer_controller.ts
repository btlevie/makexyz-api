import type { HttpContext } from '@adonisjs/core/http'
import { newCustomerValidator } from '#validators/new_customer'
import { readGrant } from '#services/project_grant_service'
import { startSignup } from '#services/signup_service'

export default class NewCustomerController {
  /**
   * Starts a customer signup. No account is created and nobody is signed in
   * here: the details wait in a pending signup until the link emailed to the
   * address is opened (signup_service.ts). Always 202 with the same message,
   * so the response never reveals whether the email is registered.
   *
   * The instant-quote project whose grant this request carries
   * (x-project-grant - same browser) is remembered and attached on confirm.
   */
  async store(ctx: HttpContext) {
    const { request, response, serialize } = ctx
    const { firstName, lastName, email, password } =
      await request.validateUsing(newCustomerValidator)

    await startSignup({ firstName, lastName, email, password, projectUuid: readGrant(ctx) })

    response.status(202)
    return await serialize({
      message: 'Check your email for a link to finish creating your account',
    })
  }
}

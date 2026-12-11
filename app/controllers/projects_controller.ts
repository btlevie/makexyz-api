import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { captureProjectEmailValidator } from '#validators/project'
import { resolveProject } from '#services/project_grant_service'
import { attachLeadCustomer } from '#services/lead_customer_service'
import { sendQuoteEmail } from '#services/quote_email_service'

export default class ProjectsController {
  /**
   * Attaches an email to an anonymous instant-quote project.
   *
   * This is "email this quote to yourself" - offered after the price is on
   * screen, optional by design: the project, its files and its quote all work
   * without it. (Configure separately requires an email alongside the
   * shipping address, so a guest who checks out always has one.) Can also
   * record the guest's marketing opt-in choice.
   *
   * Creates a Customer with no user account (`user_id` stays null) - see
   * lead_customer_service.ts.
   *
   * Then emails the quote to that address, with a link that opens it on any
   * device for 30 days (quote_email_service.ts). Capped at 5 sends per
   * project per day (quoteEmailThrottle). Returns `{ sentTo }`.
   */
  async captureEmail(ctx: HttpContext) {
    const { params, request, response, serialize } = ctx
    const { email, marketingOptIn } = await request.validateUsing(captureProjectEmailValidator)

    const project = await resolveProject(ctx, params.projectUuid)
    if (!project) {
      return response.notFound({ error: 'Project not found' })
    }
    // Lead capture is for anonymous instant quotes; a manual project already
    // belongs to the inquiry's customer.
    if (project.source === 'manual') {
      return response.conflict({ error: 'This project already belongs to an account' })
    }

    const wasOwned = project.customerId !== null
    const customer = await attachLeadCustomer(project, email, marketingOptIn)

    if (!wasOwned && customer) {
      logger.info(
        { projectUuid: project.uuid, customerUuid: customer.uuid },
        'Captured an email against an instant-quote project'
      )
    }

    try {
      await sendQuoteEmail(project, email, 'copy')
    } catch (error) {
      logger.error(
        { projectUuid: project.uuid, error: String(error) },
        'Failed to send a quote email'
      )
      return response.serviceUnavailable({
        error: "We couldn't send the email just now. Please try again in a minute.",
      })
    }

    return await serialize({ sentTo: email })
  }
}

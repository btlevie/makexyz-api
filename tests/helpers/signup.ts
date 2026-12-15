import PendingSignup from '#models/pending_signup'
import { normalizeEmail } from '#services/invitation_service'
import { signedConfirmationPath } from '#services/signup_service'

export interface SignupBody {
  firstName: string
  lastName: string
  email: string
  password: string
}

/**
 * Starts a customer signup (POST /v1/auth/new-customer) - asserts the 202 -
 * and returns the signed confirmation path that was emailed. Built from the
 * pending row rather than read from the faked mail, so specs keep their own
 * mail recorders.
 */
export async function startSignup(client: any, body: SignupBody, grant?: string | null) {
  const request = client.post('/v1/auth/new-customer')
  if (grant) request.header('x-project-grant', grant)
  const response = await request.json(body)
  response.assertStatus(202)

  const pending = await PendingSignup.query()
    .where('email', normalizeEmail(body.email))
    .orderBy('id', 'desc')
    .firstOrFail()
  return signedConfirmationPath(pending)
}

/**
 * Signs up a customer the whole way: starts the signup, then opens the
 * emailed link. Returns the confirmation response - 200, signed in as the
 * new customer (`response.session()`), body `{ data: { user, reactivated } }`.
 */
export async function signupCustomer(client: any, body: SignupBody, grant?: string | null) {
  const path = await startSignup(client, body, grant)
  return client.post(path)
}

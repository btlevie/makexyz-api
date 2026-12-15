import { PendingSignupSchema } from '#database/schema'

/** A customer signup waiting on its email link - see signup_service.ts. */
export default class PendingSignup extends PendingSignupSchema {}

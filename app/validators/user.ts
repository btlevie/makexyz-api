import vine from '@vinejs/vine'

/**
 * Shared rules for email and password.
 */
export const email = () => vine.string().email().maxLength(254)
export const password = () => vine.string().minLength(8).maxLength(32)

/**
 * Validator to use when performing self-signup
 */
export const signupValidator = vine.create({
  fullName: vine.string().nullable(),
  email: email().unique({ table: 'users', column: 'email' }),
  password: password(),
  passwordConfirmation: password().sameAs('password'),
})

/**
 * Validator to use before validating user credentials
 * during login
 */
export const loginValidator = vine.create({
  email: email(),
  password: vine.string(),
})

/**
 * The signed-in user's own profile edit (PATCH /v1/account/profile). Only the
 * name for now: email and password changes need their own confirm flows.
 */
export const updateProfileValidator = vine.create({
  fullName: vine.string().trim().minLength(1).maxLength(255),
})

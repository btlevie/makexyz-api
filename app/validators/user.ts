import vine from '@vinejs/vine'

/**
 * Shared rules for email and password.
 */
export const email = () => vine.string().email().maxLength(254)
export const password = () => vine.string().minLength(8).maxLength(32)

/**
 * Validator to use before validating user credentials
 * during login
 */
export const loginValidator = vine.create({
  email: email(),
  password: vine.string(),
  /** Optional: start the session in this role (identity_service.ts). Defaults by records. */
  role: vine.enum(['customer', 'vendor'] as const).optional(),
})

/** PUT /v1/account/role - switch the session's active role. */
export const switchRoleValidator = vine.create({
  role: vine.enum(['customer', 'vendor'] as const),
})

/**
 * The signed-in user's own profile edit (PATCH /v1/account/profile). Only the
 * name for now: email and password changes need their own confirm flows.
 */
export const updateProfileValidator = vine.create({
  fullName: vine.string().trim().minLength(1).maxLength(255),
})

/** DELETE /v1/account - the current password, re-entered before deleting. */
export const deleteAccountValidator = vine.create({
  password: vine.string(),
})

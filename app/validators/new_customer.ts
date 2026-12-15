import vine from '@vinejs/vine'

/**
 * No uniqueness check on email: signup answers the same whether or not the
 * address is registered (signup_service.ts), so it can't be used to find out.
 */
export const newCustomerValidator = vine.create({
  firstName: vine.string().trim(),
  lastName: vine.string().trim(),
  email: vine.string().email(),
  password: vine.string().trim().minLength(8),
})

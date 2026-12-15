import string from '@adonisjs/core/helpers/string'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import limiter from '@adonisjs/limiter/services/main'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import AccountExistsNotification from '#mails/account_exists_notification'
import SignupConfirmationNotification from '#mails/signup_confirmation_notification'
import Customer from '#models/customer'
import PendingSignup from '#models/pending_signup'
import User from '#models/user'
import { signedConfirmationPath } from '#services/signup_service'
import { dataOf } from '#tests/helpers/messaging'
import { signupCustomer, startSignup } from '#tests/helpers/signup'

const jane = {
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane.doe@example.com',
  password: 'password123',
}

test.group('Auth | new customer (verify-first signup)', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    await limiter.clear()
    return async () => {
      mail.restore()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('signup creates no account and emails a confirmation link', async ({ client, assert }) => {
    const { mails } = mail.fake()

    const response = await client.post('/v1/auth/new-customer').json(jane)

    response.assertStatus(202)
    assert.isNull(await User.findBy('email', jane.email))
    mails.assertSent(SignupConfirmationNotification, (sent) => sent.message.hasTo(jane.email))

    // Not signed in.
    const profile = await client.get('/v1/account/profile').withSession(response.session())
    profile.assertStatus(401)
  })

  test('confirming the link creates a verified account and signs it in', async ({
    client,
    assert,
  }) => {
    mail.fake()

    const response = await signupCustomer(client, jane)

    response.assertStatus(200)
    assert.equal(dataOf(response).user.email, jane.email)
    assert.isTrue(dataOf(response).user.emailVerified)
    assert.equal(dataOf(response).user.activeRole, 'customer')
    assert.isFalse(dataOf(response).reactivated)

    const user = await User.findByOrFail('email', jane.email)
    assert.equal(user.fullName, 'Jane Doe')
    assert.isNotNull(user.emailVerifiedAt)
    const customer = await Customer.findByOrFail('userId', user.id)
    assert.equal(customer.firstName, 'Jane')
    assert.equal(customer.lastName, 'Doe')
    assert.lengthOf(await PendingSignup.query().where('email', jane.email), 0)

    const profile = await client.get('/v1/account/profile').withSession(response.session())
    profile.assertStatus(200)

    // The password chosen at signup works (hashed once, not twice).
    const login = await client
      .post('/v1/auth/login')
      .json({ email: jane.email, password: jane.password })
    login.assertStatus(200)
  })

  test('a registered email gets the same answer, and an "account exists" email instead of a link', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const existing = await signupCustomer(client, jane)
    existing.assertStatus(200)
    const { mails } = mail.fake()

    const response = await client
      .post('/v1/auth/new-customer')
      .json({ ...jane, email: 'Jane.Doe@Example.com', password: 'another-password' })

    response.assertStatus(202)
    mails.assertSent(AccountExistsNotification, (sent) => sent.message.hasTo(jane.email))
    mails.assertNotSent(SignupConfirmationNotification)
    assert.lengthOf(await PendingSignup.query(), 0)
  })

  test('a pending signup never reserves the email - the first one confirmed wins', async ({
    client,
    assert,
  }) => {
    mail.fake()
    const squatter = await startSignup(client, { ...jane, firstName: 'Squatter' })
    const owner = await startSignup(client, { ...jane, password: 'owners-password' })

    const ownerConfirm = await client.post(owner)
    ownerConfirm.assertStatus(200)

    // Confirming cleared every pending signup for the address.
    const squatterConfirm = await client.post(squatter)
    squatterConfirm.assertStatus(403)

    const user = await User.findByOrFail('email', jane.email)
    assert.equal(user.fullName, 'Jane Doe')
  })

  test('a pending signup confirmed after the account exists gets 409', async ({ client }) => {
    mail.fake()
    const existing = await signupCustomer(client, jane)
    existing.assertStatus(200)
    // A pending row for the address that outlived the account's creation
    // (e.g. a race between two confirmations).
    const second = await PendingSignup.create({
      uuid: string.uuid(),
      email: jane.email,
      firstName: 'Other',
      lastName: 'Person',
      password: 'not-a-real-hash',
      projectId: null,
      expiresAt: DateTime.now().plus({ hours: 1 }),
    })

    const response = await client.post(signedConfirmationPath(second))
    response.assertStatus(409)
    response.assertBodyContains({ code: 'account_exists' })
  })

  test('a tampered or expired link is refused', async ({ client, assert }) => {
    mail.fake()
    const path = await startSignup(client, jane)

    const tampered = await client.post(path.replace('signature=', 'signature=x'))
    tampered.assertStatus(403)

    const pending = await PendingSignup.findByOrFail('email', jane.email)
    pending.expiresAt = DateTime.now().minus({ minutes: 1 })
    await pending.save()
    const expired = await client.post(path)
    expired.assertStatus(403)

    assert.isNull(await User.findBy('email', jane.email))
  })

  test('signup still validates its fields', async ({ client }) => {
    const response = await client
      .post('/v1/auth/new-customer')
      .json({ ...jane, email: 'not-an-email', password: 'short' })
    response.assertStatus(422)
  })
})

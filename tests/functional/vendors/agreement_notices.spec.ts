import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import string from '@adonisjs/core/helpers/string'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import env from '#start/env'
import AgreementUpdateNotification from '#mails/agreement_update_notification'
import User from '#models/user'
import Vendor from '#models/vendor'
import { sendAgreementNotices } from '#services/agreement_notice_service'

const CURRENT = '2026-09-01' // .env.test VENDOR_AGREEMENT_VERSION
const NOW = DateTime.fromISO('2027-01-10T12:00:00Z')

async function vendorWith(
  email: string,
  attributes: Partial<Pick<Vendor, 'status' | 'agreementVersion'>>
): Promise<Vendor> {
  const user = await User.create({ uuid: string.uuid(), email, password: 'password123' })
  return Vendor.create({
    uuid: string.uuid(),
    userId: user.id,
    status: 'active',
    agreementVersion: null,
    ...attributes,
  })
}

function sentTo(mails: ReturnType<typeof mail.fake>['mails']) {
  return (
    mails.sent(
      (sent) => sent instanceof AgreementUpdateNotification
    ) as AgreementUpdateNotification[]
  ).map((sent) => {
    sent.build()
    return { to: sent.message.toJSON().message.to![0] as string, kind: sent.kind, sent }
  })
}

function setEffectiveAt(value: string) {
  env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', value)
}

test.group('Vendors | agreement re-acceptance emails', (group) => {
  group.setup(async () => {
    const rollback = await testUtils.db().migrate()
    await rollback()
    await testUtils.db().migrate()
  })

  group.each.setup(async () => {
    return async () => {
      env.set('VENDOR_AGREEMENT_EFFECTIVE_AT', '')
      env.set('VENDOR_AGREEMENT_URL', 'http://localhost:3000/dashboard/agreement')
      mail.restore()
      const truncate = await testUtils.db().truncate()
      await truncate()
    }
  })

  test('emails vendors who could act on the agreement but are not on the current version', async ({
    assert,
  }) => {
    const { mails } = mail.fake()
    setEffectiveAt('2027-03-01')
    await vendorWith('active-old@example.com', { status: 'active', agreementVersion: '2025-01-01' })
    await vendorWith('active-none@example.com', { status: 'active', agreementVersion: null })
    await vendorWith('suspended@example.com', {
      status: 'suspended',
      agreementVersion: '2025-01-01',
    })
    await vendorWith('onboarding-old@example.com', {
      status: 'onboarding',
      agreementVersion: '2025-01-01',
    })
    await vendorWith('review-old@example.com', {
      status: 'pending_review',
      agreementVersion: '2025-01-01',
    })
    // Not emailed: already current, or onboarding without ever accepting one.
    await vendorWith('current@example.com', { status: 'active', agreementVersion: CURRENT })
    await vendorWith('onboarding-new@example.com', { status: 'onboarding', agreementVersion: null })

    const counts = await sendAgreementNotices(NOW)

    assert.deepEqual(counts, { notice: 5, date_moved_earlier: 0, reminder: 0 })
    const sent = sentTo(mails)
    assert.sameMembers(
      sent.map((entry) => entry.to),
      [
        'active-old@example.com',
        'active-none@example.com',
        'suspended@example.com',
        'onboarding-old@example.com',
        'review-old@example.com',
      ]
    )
    for (const entry of sent) {
      assert.equal(entry.kind, 'notice')
      assert.equal(entry.sent.actionUrl, 'http://localhost:3000/dashboard/agreement')
      assert.include(entry.sent.message.toJSON().message.text as string, 'March 1, 2027')
    }

    const vendor = await Vendor.query()
      .whereHas('user', (query) => query.where('email', 'active-old@example.com'))
      .firstOrFail()
    assert.equal(vendor.agreementNotifiedVersion, CURRENT)
    assert.equal(vendor.agreementNotifiedEffectiveAt?.toISODate(), '2027-03-01')
    assert.isNull(vendor.agreementRemindedVersion)
  })

  test('sends one notice per version, and nothing once the vendor accepts', async ({ assert }) => {
    const { mails } = mail.fake()
    setEffectiveAt('2027-03-01')
    const vendor = await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })

    await sendAgreementNotices(NOW)
    await sendAgreementNotices(NOW.plus({ hours: 1 }))
    assert.lengthOf(sentTo(mails), 1)

    vendor.agreementVersion = CURRENT
    await vendor.save()
    await sendAgreementNotices(NOW.plus({ days: 50 }))
    assert.lengthOf(sentTo(mails), 1)
  })

  test('a date moved earlier emails again; a later date does not', async ({ assert }) => {
    const { mails } = mail.fake()
    setEffectiveAt('2027-03-01')
    const vendor = await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })
    await sendAgreementNotices(NOW)

    // Later: nothing, and the date they were told stays.
    setEffectiveAt('2027-04-01')
    await sendAgreementNotices(NOW.plus({ hours: 1 }))
    assert.lengthOf(sentTo(mails), 1)
    await vendor.refresh()
    assert.equal(vendor.agreementNotifiedEffectiveAt?.toISODate(), '2027-03-01')

    // Earlier than April but still after March 1: nothing either.
    setEffectiveAt('2027-03-15')
    await sendAgreementNotices(NOW.plus({ hours: 2 }))
    assert.lengthOf(sentTo(mails), 1)

    // Earlier than they were told: one email naming both dates.
    setEffectiveAt('2027-02-15')
    await sendAgreementNotices(NOW.plus({ hours: 3 }))
    const sent = sentTo(mails)
    assert.lengthOf(sent, 2)
    assert.equal(sent[1].kind, 'date_moved_earlier')
    const text = sent[1].sent.message.toJSON().message.text as string
    assert.include(text, 'February 15, 2027')
    assert.include(text, 'March 1, 2027')
    await vendor.refresh()
    assert.equal(vendor.agreementNotifiedEffectiveAt?.toISODate(), '2027-02-15')
  })

  test('removing the date after a notice counts as moving it earlier', async ({ assert }) => {
    const { mails } = mail.fake()
    setEffectiveAt('2027-03-01')
    await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })
    await sendAgreementNotices(NOW)

    setEffectiveAt('')
    await sendAgreementNotices(NOW.plus({ hours: 1 }))

    const sent = sentTo(mails)
    assert.deepEqual(
      sent.map((entry) => entry.kind),
      ['notice', 'date_moved_earlier']
    )
    assert.include(sent[1].sent.message.toJSON().message.text as string, 'now in effect')
  })

  test('reminds once, five days before the effective date', async ({ assert }) => {
    const { mails } = mail.fake()
    setEffectiveAt('2027-03-01')
    const vendor = await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })
    await sendAgreementNotices(NOW)

    // Six days out: not yet.
    await sendAgreementNotices(DateTime.fromISO('2027-02-23T00:00:00Z'))
    assert.lengthOf(sentTo(mails), 1)

    await sendAgreementNotices(DateTime.fromISO('2027-02-24T00:00:00Z'))
    await sendAgreementNotices(DateTime.fromISO('2027-02-25T00:00:00Z'))
    const sent = sentTo(mails)
    assert.deepEqual(
      sent.map((entry) => entry.kind),
      ['notice', 'reminder']
    )
    await vendor.refresh()
    assert.equal(vendor.agreementRemindedVersion, CURRENT)

    // Past the date: no more reminders.
    await sendAgreementNotices(DateTime.fromISO('2027-03-02T00:00:00Z'))
    assert.lengthOf(sentTo(mails), 2)
  })

  test('skips the reminder when the notice went out inside the window', async ({ assert }) => {
    const { mails } = mail.fake()
    setEffectiveAt('2027-03-01')
    await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })

    await sendAgreementNotices(DateTime.fromISO('2027-02-27T00:00:00Z'))
    await sendAgreementNotices(DateTime.fromISO('2027-02-28T00:00:00Z'))

    assert.deepEqual(
      sentTo(mails).map((entry) => entry.kind),
      ['notice']
    )
  })

  test('a date moved earlier resets the reminder for the new date', async ({ assert }) => {
    const { mails } = mail.fake()
    setEffectiveAt('2027-03-01')
    await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })
    await sendAgreementNotices(NOW)
    await sendAgreementNotices(DateTime.fromISO('2027-02-25T00:00:00Z')) // reminder

    setEffectiveAt('2027-04-01') // later - nothing
    setEffectiveAt('2027-02-28') // earlier, and inside the window: counts as the reminder
    await sendAgreementNotices(DateTime.fromISO('2027-02-25T06:00:00Z'))
    await sendAgreementNotices(DateTime.fromISO('2027-02-26T00:00:00Z'))

    assert.deepEqual(
      sentTo(mails).map((entry) => entry.kind),
      ['notice', 'reminder', 'date_moved_earlier']
    )
  })

  test('a failed send records nothing and is retried on the next run', async ({ assert }) => {
    const vendor = await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })
    const send = mail.send
    mail.send = async () => {
      throw new Error('SES is down')
    }
    try {
      const counts = await sendAgreementNotices(NOW)
      assert.equal(counts.notice, 0)
    } finally {
      mail.send = send
    }
    await vendor.refresh()
    assert.isNull(vendor.agreementNotifiedVersion)

    const { mails } = mail.fake()
    await sendAgreementNotices(NOW.plus({ hours: 1 }))
    assert.lengthOf(sentTo(mails), 1)
  })

  test('sends nothing without the agreement page configured', async ({ assert }) => {
    const { mails } = mail.fake()
    env.set('VENDOR_AGREEMENT_URL', '')
    const vendor = await vendorWith('vendor@example.com', { agreementVersion: '2025-01-01' })

    await sendAgreementNotices(NOW)

    assert.lengthOf(sentTo(mails), 0)
    await vendor.refresh()
    assert.isNull(vendor.agreementNotifiedVersion)
  })
})

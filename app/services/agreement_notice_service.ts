/**
 * Re-acceptance emails for a new vendor agreement version (the
 * NotifyAgreementUpdate job). Publishing a version is an env change -
 * VENDOR_AGREEMENT_VERSION plus VENDOR_AGREEMENT_EFFECTIVE_AT - so nothing
 * runs at that moment; this sweep finds the vendors who haven't accepted it.
 * See docs/VENDOR_ONBOARDING.md › Agreement versions.
 *
 * Who: active and suspended vendors not on the current version (including any
 * who never accepted one), and onboarding / pending-review vendors who
 * accepted an earlier version. Vendors who never accepted any and are still
 * onboarding aren't emailed - their checklist already asks.
 *
 * Each vendor gets at most one email per run, the first that applies:
 * 1. `notice` - once per version.
 * 2. `date_moved_earlier` - the effective date is now earlier than the one
 *    they were told. A later date sends nothing, and the stored date stays
 *    the one they were told.
 * 3. `reminder` - once per version, `reminderDaysBefore` days before the
 *    effective date. A notice that already went out inside that window
 *    counts as the reminder (they were only just told).
 *
 * What each vendor was told lives on the vendor row
 * (agreement_notified_version / _effective_at, agreement_reminded_version),
 * written only after the send succeeds - a failed send is retried next run.
 */
import logger from '@adonisjs/core/services/logger'
import mail from '@adonisjs/mail/services/main'
import { DateTime } from 'luxon'
import vendorAgreementConfig from '#config/vendor_agreement'
import env from '#start/env'
import AgreementUpdateNotification, {
  type AgreementNoticeKind,
} from '#mails/agreement_update_notification'
import Vendor from '#models/vendor'
import {
  currentAgreementEffectiveAt,
  currentAgreementVersion,
} from '#services/vendor_onboarding_service'

export type AgreementNoticeCounts = Record<AgreementNoticeKind, number>

/**
 * Whether `effectiveAt` (null = in effect now) is earlier than `toldAt`, the
 * date the vendor was given (null = "in effect now", which nothing precedes).
 */
function movedEarlier(effectiveAt: DateTime | null, toldAt: DateTime | null, now: DateTime) {
  if (toldAt === null) return false
  return (effectiveAt ?? now) < toldAt
}

/** Whether `now` is inside the reminder window before a future effective date. */
function insideReminderWindow(effectiveAt: DateTime | null, now: DateTime): boolean {
  if (effectiveAt === null || effectiveAt <= now) return false
  return effectiveAt.diff(now, 'days').days <= vendorAgreementConfig.reminderDaysBefore
}

/** The email this vendor is due, if any (see the file comment for the order). */
export function dueAgreementNotice(
  vendor: Pick<
    Vendor,
    'agreementNotifiedVersion' | 'agreementNotifiedEffectiveAt' | 'agreementRemindedVersion'
  >,
  version: string,
  effectiveAt: DateTime | null,
  now: DateTime
): AgreementNoticeKind | null {
  if (vendor.agreementNotifiedVersion !== version) return 'notice'
  if (movedEarlier(effectiveAt, vendor.agreementNotifiedEffectiveAt, now)) {
    return 'date_moved_earlier'
  }
  if (vendor.agreementRemindedVersion !== version && insideReminderWindow(effectiveAt, now)) {
    return 'reminder'
  }
  return null
}

/** Vendors who should hear about `version` - see the file comment. */
function recipients(version: string) {
  return Vendor.query()
    .where((query) => query.whereNull('agreementVersion').orWhereNot('agreementVersion', version))
    .where((query) =>
      query
        .whereIn('status', ['active', 'suspended'])
        .orWhere((onboarding) =>
          onboarding
            .whereIn('status', ['onboarding', 'pending_review'])
            .whereNotNull('agreementVersion')
        )
    )
    .preload('user')
    .orderBy('id', 'asc')
}

export async function sendAgreementNotices(
  now: DateTime = DateTime.now()
): Promise<AgreementNoticeCounts> {
  const counts: AgreementNoticeCounts = { notice: 0, date_moved_earlier: 0, reminder: 0 }
  const actionUrl = env.get('VENDOR_AGREEMENT_URL')
  if (!actionUrl) {
    logger.warn('VENDOR_AGREEMENT_URL is not set - agreement re-acceptance emails are not sent')
    return counts
  }

  const version = currentAgreementVersion()
  const effectiveAt = currentAgreementEffectiveAt()
  const vendors = await recipients(version)

  for (const vendor of vendors) {
    const kind = dueAgreementNotice(vendor, version, effectiveAt, now)
    const email = vendor.user?.email
    if (!kind || !email) continue

    try {
      await mail.send(
        new AgreementUpdateNotification(
          email,
          kind,
          version,
          effectiveAt,
          actionUrl,
          kind === 'date_moved_earlier' ? vendor.agreementNotifiedEffectiveAt : null
        )
      )
    } catch (error) {
      logger.error(
        { vendorUuid: vendor.uuid, kind, error: String(error) },
        'Failed to send an agreement re-acceptance email'
      )
      continue
    }

    // A notice (or new date) inside the reminder window doubles as the reminder.
    const remindedNow = insideReminderWindow(effectiveAt, now) ? version : null
    if (kind === 'notice') {
      vendor.merge({
        agreementNotifiedVersion: version,
        agreementNotifiedEffectiveAt: effectiveAt,
        agreementRemindedVersion: remindedNow,
      })
    } else if (kind === 'date_moved_earlier') {
      vendor.merge({
        agreementNotifiedEffectiveAt: effectiveAt,
        agreementRemindedVersion: remindedNow,
      })
    } else {
      vendor.merge({ agreementRemindedVersion: version })
    }
    await vendor.save()
    counts[kind]++
  }

  if (
    counts.notice > 0 &&
    effectiveAt !== null &&
    effectiveAt.diff(now, 'days').days < vendorAgreementConfig.minimumNoticeDays
  ) {
    logger.warn(
      { version, effectiveAt: effectiveAt.toISO(), notices: counts.notice },
      `Agreement notices went out less than ${vendorAgreementConfig.minimumNoticeDays} days before the effective date`
    )
  }
  return counts
}

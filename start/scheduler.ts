/*
|--------------------------------------------------------------------------
| Scheduler
|--------------------------------------------------------------------------
|
| This file is used to define scheduled jobs. You can schedule jobs to run
| at specific intervals using cron expressions or duration strings.
|
| Example:
|
|   import SendWeeklyReport from '#jobs/send_weekly_report'
|
|   SendWeeklyReport.schedule({ userId: 1 })
|     .cron('0 9 * * MON')
|     .run()
|
| These require a worker to be running: `node ace queue:work`.
|
*/

import ExpireAbandonedProjects from '#jobs/expire_abandoned_projects'
import PurgeExpiredProjects from '#jobs/purge_expired_projects'
import EscalateOrderRouting from '#jobs/escalate_order_routing'
import ExpireCheckoutSessions from '#jobs/expire_checkout_sessions'
import ProcessVendorPayouts from '#jobs/process_vendor_payouts'
import CloseExpiredConversations from '#jobs/close_expired_conversations'
import RescanRecentUrls from '#jobs/rescan_recent_urls'
import SweepHeldMessages from '#jobs/sweep_held_messages'
import RecomputeRiskProfiles from '#jobs/recompute_risk_profiles'
import DetectBehaviorPatterns from '#jobs/detect_behavior_patterns'
import SampleAuditMessages from '#jobs/sample_audit_messages'
import DiscoverAbusePatterns from '#jobs/discover_abuse_patterns'
import SendModerationDigest from '#jobs/send_moderation_digest'
import RefreshPlaceCoordinates from '#jobs/refresh_place_coordinates'
import RefreshPlaceIds from '#jobs/refresh_place_ids'
import PurgeSearchEventCoordinates from '#jobs/purge_search_event_coordinates'
import RecomputeVendorResponseStats from '#jobs/recompute_vendor_response_stats'
import ExpireManualQuotes from '#jobs/expire_manual_quotes'
import CaptureManualOrders from '#jobs/capture_manual_orders'
import FlagUnconfirmedDeliveries from '#jobs/flag_unconfirmed_deliveries'
import ScoreCityPages from '#jobs/score_city_pages'
import LocationCandidatesDigest from '#jobs/location_candidates_digest'
import SendRatingRequests from '#jobs/send_rating_requests'
import NotifyAgreementUpdate from '#jobs/notify_agreement_update'

/**
 * Abandoned instant-quote cleanup, in two stages so it stays reversible for a
 * while: expire first (marking the project expired and its open quotes rejected
 * as `abandoned`), then reclaim the storage after a grace window.
 *
 * Both are daily - the TTLs are measured in days, so there is nothing to gain
 * from running them more often.
 *
 * The stable `id()` matters: this file is preloaded on every boot, so without
 * one each restart would register another copy of the same schedule.
 *
 * This scheduler has no withoutOverlapping(); both jobs are written to be safe
 * if they do overlap - expire re-queries by cutoff, and purge locks each project
 * row and re-checks before acting.
 */
ExpireAbandonedProjects.schedule({}).id('expire-abandoned-projects').cron('15 3 * * *').run()

// An hour after expire, so a project expired by tonight's run isn't purged by a
// sweep running alongside it.
PurgeExpiredProjects.schedule({}).id('purge-expired-projects').cron('15 4 * * *').run()

/**
 * Hourly: moves any order past its preferred-routing window into the open
 * queue so it isn't stuck waiting on preferred vendors indefinitely.
 */
EscalateOrderRouting.schedule({}).id('escalate-order-routing').cron('0 * * * *').run()

// Offset five minutes from the routing escalation above so the two hourly
// jobs don't contend for the same rows at the same moment.
ExpireCheckoutSessions.schedule({}).id('expire-checkout-sessions').cron('5 * * * *').run()

/**
 * Hourly vendor payouts, offset from the other hourly jobs. Overlap-safe: each
 * payout is claimed under a row lock and re-checked, and every send carries
 * the payout's idempotency key (see vendor_payout_service.ts).
 */
ProcessVendorPayouts.schedule({}).id('process-vendor-payouts').cron('20 * * * *').run()

/**
 * Hourly: idle inquiries and finished order threads become read-only (see
 * conversation_service.ts). Bookkeeping only - posts to a finished order are
 * refused the moment it finishes - so hourly is plenty.
 */
CloseExpiredConversations.schedule({}).id('close-expired-conversations').cron('35 * * * *').run()

/**
 * Every 6 hours: re-checks links sent in the last 30 days whose cached
 * verdict expired, and takes down messages whose link turned malicious (see
 * message_analysis_service.ts). Overlap-safe: a rescan only re-analyses and
 * removes, both idempotent.
 */
RescanRecentUrls.schedule({}).id('rescan-recent-urls').cron('45 */6 * * *').run()

/**
 * Every 10 minutes: a message held for automated analysis too long gets a
 * final pass, after which anything undecided goes to a person - so a lost job
 * never leaves a message held. Overlap-safe: the pass re-checks the status
 * under a row lock.
 */
SweepHeldMessages.schedule({}).id('sweep-held-messages').cron('*/10 * * * *').run()

/**
 * Hourly: messaging risk profiles - counters, automatic trust tiers and the
 * volume baseline (messaging_risk_service.ts). Overlap-safe: each refresh
 * recomputes from scratch and behavioral cases are deduplicated.
 */
RecomputeRiskProfiles.schedule({}).id('recompute-risk-profiles').cron('50 * * * *').run()

// Daily, after the night's other jobs: cross-account patterns, then the audit sample.
DetectBehaviorPatterns.schedule({}).id('detect-behavior-patterns').cron('30 5 * * *').run()
SampleAuditMessages.schedule({}).id('sample-audit-messages').cron('0 6 * * *').run()

// Daily at 08:00: tell admins when senders are waiting on held messages.
SendModerationDigest.schedule({}).id('send-moderation-digest').cron('0 8 * * *').run()

// Weekly, Monday morning: cluster last week's confirmed violations for new rules.
DiscoverAbusePatterns.schedule({}).id('discover-abuse-patterns').cron('0 7 * * 1').run()

/**
 * Vendor directory (docs/plans/manual_quotes.md, section 2). Google lets us
 * keep coordinates for 30 days: daily, re-fetch city coordinates about to
 * expire and delete expired ones. Monthly, refresh place IDs older than 12
 * months (free). Overlap-safe: refreshes are upserts keyed by place ID.
 */
RefreshPlaceCoordinates.schedule({}).id('refresh-place-coordinates').cron('40 2 * * *').run()
RefreshPlaceIds.schedule({}).id('refresh-place-ids').cron('10 2 1 * *').run()

// Daily: search events keep coordinates for 30 days only.
PurgeSearchEventCoordinates.schedule({})
  .id('purge-search-event-coordinates')
  .cron('55 3 * * *')
  .run()

// Daily: response rate/time, so unanswered inquiries age into the rate.
RecomputeVendorResponseStats.schedule({})
  .id('recompute-vendor-response-stats')
  .cron('25 4 * * *')
  .run()

/**
 * Hourly: manual quotes past the vendor's validity become rejected/abandoned
 * (manual_quote_service.ts). Overlap-safe: each update is conditional on the
 * quote still being sent.
 */
ExpireManualQuotes.schedule({}).id('expire-manual-quotes').cron('40 * * * *').run()

/**
 * Hourly: a manual order is captured at checkout; one whose capture failed
 * is retried here. Overlap-safe: capture locks the payment and only moves an
 * authorized one.
 */
CaptureManualOrders.schedule({}).id('capture-manual-orders').cron('25 * * * *').run()

/**
 * Daily: manual orders on vendor-entered tracking with no carrier delivery
 * after 21 days get a case for an admin (confirm delivery or refund).
 * Deduplicated per order, so overlap is harmless.
 */
FlagUnconfirmedDeliveries.schedule({}).id('flag-unconfirmed-deliveries').cron('45 6 * * *').run()

/**
 * Weekly, Monday: the city-page SEO loop (docs/plans/manual_quotes.md, 2g).
 * Score pages first (indexable or noindex, served areas), then email admins
 * the places people searched that still have no page. Both are idempotent.
 */
ScoreCityPages.schedule({}).id('score-city-pages').cron('15 5 * * 1').run()
LocationCandidatesDigest.schedule({}).id('location-candidates-digest').cron('0 9 * * 1').run()

/**
 * Daily: rating-request emails for delivered orders (days 3, 7, 14). Each
 * send bumps the order's request count, so overlap can't double-send.
 */
SendRatingRequests.schedule({}).id('send-rating-requests').cron('0 15 * * *').run()

/**
 * Hourly: vendor agreement re-acceptance emails - the notice for a new
 * version, an earlier-date notice, and the reminder a few days before it takes
 * effect (agreement_notice_service.ts). Hourly so the reminder lands close to
 * its day. Each email is recorded on the vendor after it's sent, so a rerun
 * doesn't repeat it.
 */
NotifyAgreementUpdate.schedule({}).id('notify-agreement-update').cron('10 * * * *').run()

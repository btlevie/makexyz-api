/**
 * Fails server boot while the legacy payout import hasn't run, so vendors
 * can't be invited - and accept with nothing linked - before it has
 * (legacy_payout_account_service.ts). Required in production unless
 * LEGACY_PAYOUT_IMPORT_REQUIRED says otherwise.
 *
 * Registered `environment: ['web']` in adonisrc.ts, like
 * start/material_defaults.ts: migrations, the import command itself and the
 * test suite run as console/test and aren't blocked - otherwise the import
 * could never run.
 *
 * Deploy order for the first release with this: migrations, then the import,
 * then roll the web service. A web task started first fails its health check
 * and ECS keeps the old ones running.
 */
import { assertLegacyPayoutImportDone } from '#services/legacy_payout_account_service'

await assertLegacyPayoutImportDone()

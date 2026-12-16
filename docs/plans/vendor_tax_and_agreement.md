# Vendor tax forms and agreement versions

Status: **built** (2026-12-15). `docs/VENDOR_ONBOARDING.md` is now the reference for how it works; this file keeps the reasoning. Covers six changes to vendor onboarding and payouts:

1. tax forms matched to the vendor's country;
2. the agreement version is required for the app to start;
3. an effective date for each agreement version;
4. re-acceptance emails (notice, earlier-date notice, reminder), sent by a job;
5. Stripe payouts for non-US vendors (built, then narrowed back to US only - see section 5);
6. bringing existing vendors' Stripe and PayPal payout details over from the legacy app.

`docs/VENDOR_ONBOARDING.md` must be updated in the same change as any of this.

---

## 1. Tax: required for everyone, form matched to country

Today every vendor must upload a tax form and an admin must verify it, but nothing checks that the form fits the vendor.

1. `PUT /v1/vendor/onboarding/tax` checks the form against the country on the default business address:
   - **US address:** `w9`, with a US classification (individual, sole prop, C corp, S corp, partnership, LLC).
   - **Non-US address:** `w8ben` with `foreign_individual`, or `w8bene` with `foreign_entity`.
   - A mismatch returns `422` and names the form needed.
   - Uploading before an address exists is refused with "add your business address first".
2. The `tax` checklist detail names the needed form, e.g. "Upload your W-8BEN or W-8BEN-E".
3. The item goes back to incomplete if the address moves to a country the form no longer fits. This only affects the checklist: an active vendor stays active.
4. The admin `tax_verified` step is unchanged.

Not doing: the US-only option (skipping tax for non-US vendors). Without a W-8, IRS presumption rules can treat a payee as a US person, which can mean 24% backup withholding.

Related: Stripe Connect accounts are created with `country: 'US'` today, so non-US vendors can only be paid through PayPal. Section 5 changes that.

---

## 2. Agreement: always required, and the app won't start without a version

The agreement stays required everywhere it is today: the onboarding checklist, order acceptance and sending manual quotes. The frontend now presents it, with the text in `makexyz-app/app/agreements/versions/<version>.md`.

**Today:** `VENDOR_AGREEMENT_VERSION` is required only in production (`Env.schema.string.optionalWhen(...)` in `start/env.ts`). Elsewhere the app starts without it, and then no vendor can complete the agreement step.

**Changes:**
1. `start/env.ts`: `VENDOR_AGREEMENT_VERSION: Env.schema.string()`, required in every environment. The app refuses to start, for the server and for commands, with AdonisJS's missing-variable error. An empty value counts as missing.
2. `currentAgreementVersion()` returns `string`, never `null`. The "not configured" branches go: `AgreementVersionError('The vendor agreement is not configured yet')` in `acceptAgreement`, and the `current !== null` part of `hasCurrentAgreement`.
3. `.env.example` gets a real example value with a comment that the app won't start without it. `.env.test` already sets one (`2026-09-01`).
4. The comment on `currentAgreementVersion()` about the unconfigured case is updated.

**Not checked by the API:** whether the frontend has a text file for the version. The API never sees those files. The frontend shows nothing in production when the file is missing, so publishing a version means adding the file and deploying the app before setting the variable in the API (the order in `makexyz-app/app/agreements/README.md`).

---

## 3. Effective date for each version

**Why:** today a new version takes effect the moment the env change is deployed. The draft agreement (section 11.6) promises vendors notice before a new version takes effect, and lets them accept early.

**Config:** a new optional env variable, `VENDOR_AGREEMENT_EFFECTIVE_AT`, an ISO date or date-time (e.g. `2027-02-01`, read as UTC midnight).
- Unset means the version is effective as soon as it's deployed.
- An invalid value fails at boot (parsed with Luxon in `start/env.ts` or the service), so a typo never silently means "effective now".
- It's set and bumped together with `VENDOR_AGREEMENT_VERSION`.

**Rules:**

| Check | Before the effective date | From the effective date |
|---|---|---|
| Accepting orders and sending manual quotes (`hasCurrentAgreement`) | Not blocked by the new version: whatever the vendor could do before still works | Requires `agreementVersion` = the current version |
| Onboarding checklist `agreement` item (new vendors submitting for review) | Requires the current (upcoming) version, so new vendors sign the new terms straight away | Same |
| `POST /v1/vendor/onboarding/agreement` | Accepts the current version, so vendors can accept early | Same |

- `hasCurrentAgreement(vendor)` becomes `now < effectiveAt || vendor.agreementVersion === current`. It keeps one call site per gate, unchanged.
- The onboarding payload adds `agreement.effectiveAt` (null when unset). The frontend can then show "new terms take effect on …".
- No table is needed for the gate: the vendor row's `agreement_version` / `_accepted_at` / `_accepted_ip` stay as they are, and `agreement_accepted` audit events keep the history.

**Not enforced in code:** the length of the notice period, e.g. the draft's [30] days. That's an operating rule for whoever bumps the version. The job in section 4 logs a warning when it first notifies vendors less than 30 days before the effective date.

---

## 4. Re-acceptance emails, sent by a job

### Who is emailed

| Vendor status | Emailed when |
|---|---|
| `active`, `suspended` | `agreement_version` ≠ the current version, including any who never accepted one |
| `onboarding`, `pending_review` | They accepted the previous version (`agreement_version` is set and ≠ the current version). Vendors who never accepted one aren't emailed: the checklist already asks them. |

### The three emails

One mail class, `app/mails/agreement_update_notification.ts`, with a `kind`. It uses the `#mails/layout` helpers like the invitation email. Every variant links to the vendor dashboard's agreement step. The frontend URL is `VENDOR_AGREEMENT_URL` (the dashboard's agreement page, required in production); no email is sent while it's unset, as with invitations.

| Kind | Sent | Says |
|---|---|---|
| `notice` | Once per version, the first time the job finds the vendor hasn't accepted it | A new vendor agreement (version X) takes effect on [date]. Accept it before then to keep accepting orders and sending quotes. Orders already accepted aren't affected. If the effective date is unset or already passed: accept it now to keep accepting orders. |
| `date_moved_earlier` | When the effective date is moved **earlier** than the date the vendor was last told (see below) | The new agreement now takes effect sooner, on [new date] instead of [old date]. |
| `reminder` | Once per version, **5 days** before the effective date, to vendors who still haven't accepted | The new agreement takes effect on [date], in 5 days. |

### Rules

- **Re-notice on a date change:** a vendor is emailed again only if the effective date changes *after* they were notified *and* the new date is earlier than the date they were told. An unset effective date counts as "effective at deployment", so removing the date after a notice counts as moving it earlier. Moving the date later sends nothing, and the stored date stays the one the vendor was told. If it later moves earlier again but is still after that date, nothing is sent either.
- **Reminder:**
  - It's sent only when an effective date is set and still in the future.
  - It's skipped when the vendor's notice (or date-moved email) went out less than 5 days before the effective date. They were only just told.
  - A `date_moved_earlier` email resets the reminder, so it's timed against the new date.
  - The 5 days is a constant in a new `config/vendor_agreement.ts` (`reminderDaysBefore: 5`), easy to change.
- **Accepting stops everything:** once a vendor's `agreement_version` matches the current version, they get no more emails about it.

### The job

`app/jobs/notify_agreement_update.ts`, scheduled in `start/scheduler.ts` with a fixed `.id()` like the existing jobs.
- **Schedule:** hourly, so the reminder lands close to 5 days out and a date-moved email goes out soon after the change. A daily run would also work.
- **Each run:**
  1. It finds the recipients above who haven't accepted the current version.
  2. For each one, it picks at most one email, in this order: `notice` (not yet notified about this version), `date_moved_earlier` (current effective date earlier than the one they were told), `reminder` (inside the 5-day window, not yet reminded about this version). It sends it and records it.
- **No admin action:** changing `VENDOR_AGREEMENT_VERSION` and `VENDOR_AGREEMENT_EFFECTIVE_AT` and deploying is all it takes to trigger it.
- **Safe to repeat:** it can run repeatedly and after restarts without sending twice.
- **Failures:** sending is best-effort, as everywhere. A failure is logged and nothing is recorded, so the next run retries.
- **Short notice:** it logs a warning when the first notice for a version goes out less than 30 days before the effective date.

### State

Three new nullable columns on `vendors`, in one migration:

| Column | Set when |
|---|---|
| `agreement_notified_version` (string) | A `notice` is sent |
| `agreement_notified_effective_at` (timestamp) | A `notice` or `date_moved_earlier` email is sent: the effective date the vendor was told (null = "effective now") |
| `agreement_reminded_version` (string) | A `reminder` is sent. Cleared by a `date_moved_earlier` email. |

Adding them needs a `database/schema.ts` regeneration through a throwaway Postgres database.

---

## 5. Stripe payouts for non-US vendors

> **Outcome (2026-12-16): Stripe stays US only.** Built as below, then reversed after checking Stripe's current docs: cross-border payouts from a US platform only reach Canada, the UK, the EEA and Switzerland; they can't go to `recipient`-agreement accounts at all; and the `full` agreement can require `card_payments`, which makes the vendor a merchant. Neither fits our model. `config/payouts.ts` lists only `US`, the recipient-agreement code was removed, and non-US vendors use PayPal. What stayed: the address check before Stripe onboarding, `vendors.stripe_account_country`, the moved-country flag (now cleared by connecting PayPal), and `payoutOptions` in the onboarding payload. Alternatives considered (Stripe Global Payouts, BILL, Trolley/Tipalti, Column) are summarized in `docs/VENDOR_ONBOARDING.md` › Payout country. The rest of this section is the original plan, kept for the record.

**Today:** `RealStripeConnectClient.createExpressAccount` hard-codes `country: 'US'` (`stripe_connect_service.ts`). That's our choice, not a Stripe limit; the commit that added it (`781f81f`) gives no reason. Non-US vendors can only use PayPal.

**What Stripe offers** (from Stripe's docs; check the current country list and fees before building): a US platform can send transfers to connected accounts in many other countries through **cross-border payouts**. The account is created with the vendor's country and Stripe's `recipient` service agreement, and has only the `transfers` capability, which is already all we request. Cross-border transfers have extra fees and currency conversion, paid as Stripe's pricing sets out.

**Changes:**
1. `createExpressAccount` takes the vendor's country, from the default business address:
   - `US`: unchanged.
   - Other supported countries: `country` set to it, plus `tos_acceptance: { service_agreement: 'recipient' }`.
2. A list of supported countries in config (`config/payouts.ts`, `stripeCountries`), kept in step with Stripe's cross-border list.
   - `POST /v1/vendor/payout-method/stripe` refuses an unsupported country with `422` and a message pointing to PayPal.
   - It also refuses a vendor with no business address yet ("add your business address first"), the same as the tax upload.
3. **Country is fixed per account.** We store the account's country on the vendor: a new column, `vendors.stripe_account_country`.
   - If the vendor's address moves to another country, the Stripe payout method is flagged with a `payoutMethodError` ("your business moved country - reconnect your payouts"), using the existing error path. Acceptance is blocked and payouts are held until they reconnect.
   - Reconnecting creates a new account for the new country and replaces `stripe_account_id`. Payouts already sent are unaffected; held ones re-queue through the existing `requeueAfterPayoutMethodFixed`.
4. **Currency:** transfers stay in USD from the platform balance, so the payout code doesn't change. Stripe converts on the vendor's side. This matches section 5.4 of the draft agreement.
5. The onboarding payload shows the vendor which payout providers are available for their country, so the frontend can hide Stripe where it isn't.

---

## 6. Existing vendors' payout accounts (legacy migration)

**Goal:** link each legacy vendor's payout details to their **email** before they're invited, so that during onboarding they see their payout account is already linked, or one sign-in away.

### What the legacy app has

From the legacy repo (`xyz/apis/stripe_client.py`, `xyz/models/main.py`):

| Legacy field | What it is | Can it be used as is? |
|---|---|---|
| `Profile.stripe_account_id` | A Stripe connected account created under **MakeXYZ's own Stripe platform**. Older vendors have **Custom** accounts (`card_payments` + `transfers`), newer ones **Express**; all `country='US'`. | **Yes.** It's already our account. **Confirmed:** the new API uses the same live Stripe account. |
| `Profile.paypal_email` | An email address the vendor **typed in**; the legacy app paid PayPal payouts to it. Never verified. | **No.** The new system only pays a verified PayPal payer id from Log in with PayPal, never a typed email (`completePaypalConnect`), so a mistyped or someone else's address can't receive payouts. |
| `Profile.primary_payment_method` | Which one the vendor was paid with: `paypal` or bank (Stripe). | Used to pick which method to put first. |

So Stripe accounts are linked outright, and PayPal becomes a **one-step sign-in**: the vendor is shown the PayPal address they used before and signs in with PayPal to confirm it.

### Table: `legacy_payout_accounts`

One table, one migration:

| Column | Notes |
|---|---|
| `id`, `uuid` | As other tables |
| `email` | The vendor's login email, normalized (trimmed, lower-case) the same way as invitations; unique |
| `stripe_account_id` | Nullable; unique |
| `stripe_account_type` | `custom` or `express`, from Stripe |
| `stripe_country` | From Stripe |
| `stripe_payouts_enabled` | Snapshot from Stripe at import; the live value is re-read when the vendor views their payout method, as today |
| `stripe_verified_at` | When the import confirmed the account with Stripe |
| `paypal_email` | Nullable; the legacy typed address, kept only as a hint |
| `primary_method` | `stripe`, `paypal` or null, from `primary_payment_method` |
| `vendor_id` | Nullable FK to vendors, set when claimed |
| `claimed_at` | When it was attached to the vendor |
| `paypal_confirmed_at` | When the vendor signed in with PayPal after claiming |
| `created_at`, `updated_at` | |

### Import: `node ace legacy:import-payout-accounts accounts.json`

Same style as the other legacy imports: a JSON export, no legacy database credentials in this app. Unlike them, it **runs once**. **A developer produces the export** from the legacy database. One row per legacy maker with any payout details:

    { "makerEmail": "shop@example.com",
      "stripeAccountId": "acct_..." | null,
      "paypalEmail": "pay@example.com" | null,
      "primaryMethod": "stripe" | "paypal" | null }

It **refuses to run** if `legacy_payout_accounts` already has any rows, so a second run can't mix two exports. Payout details for anyone missed are linked by an admin instead (see "Vendors who used a different email").

For each row, the command:
1. **Stripe:** retrieves the account from Stripe. A failure means it isn't on our platform, or was deleted: the Stripe part is reported and dropped, the rest of the row still imports. **This check is what makes an imported id safe to trust.** It then checks the account has the `transfers` capability and reads its type, country and `payouts_enabled`.
2. **PayPal:** checks `paypalEmail` is a well-formed address and stores it. Nothing is sent to PayPal.
3. Rejects duplicates within the file: the same email twice, or the same Stripe account under two emails. Those rows are reported and skipped.

All the Stripe lookups happen first. Then every row is inserted in **one transaction**, so a run that fails part-way (bad file, database error) leaves the table empty and can simply be run again.

Vendors don't exist yet when it runs: in production the server can't start until the import is done (see "Startup check"), so nobody can have accepted an invitation. Linking always happens at acceptance.

The import never contacts vendors.

At the end it prints a summary: rows in the file, rows imported, and each skipped row with its reason.

### Claiming

- **When:** in `acceptInvitation`, in the same transaction that creates the vendor, look up an unclaimed `legacy_payout_accounts` row for the invitation's email.
  - The invitation was emailed to that address, and a signed-in existing account must have that same email (`assertInvitable` finds the user by the invitation email). So accepting it proves the vendor owns the mailbox the legacy payout details were registered to.
- **Stripe:** if the row has a verified Stripe account, it's set on the vendor: `stripe_account_id`, `stripe_account_country` and `stripe_payouts_enabled` (from the snapshot). The vendor never types or sees the id.
- **Active provider** (`payout_provider`):
  - `stripe` when the legacy primary was Stripe, or when there's a Stripe account and no PayPal email.
  - Left unset when the legacy primary was PayPal. The Stripe account, if any, is still attached so the vendor can choose it, but nothing is paid until they confirm PayPal or pick Stripe.
- The row gets `vendor_id` and `claimed_at`, and the vendor gets an audit event `payout_account_linked` with `source: 'legacy_import'` and what was linked.
- A claimed row is never claimed again.

### Confirming PayPal

- When a claimed row has a PayPal email, the onboarding payout step offers **"Sign in with PayPal"**, using the existing Log in with PayPal flow (`startPaypalConnect` / `completePaypalConnect`), unchanged in how it verifies the account.
- After sign-in, `completePaypalConnect` compares the verified PayPal email with the legacy one (case-insensitive):
  - **Match:** sets `paypal_confirmed_at` on the row. The checklist says "Your PayPal account from MakeXYZ is connected".
  - **No match:** the verified account is still connected, since it's verified and theirs. The audit event records the mismatch, and the checklist says "PayPal connected" without "from MakeXYZ".
- The legacy address is never used as a payout destination, at any point.

### How the vendor knows

Not in the invitation email.

| Where | What it shows |
|---|---|
| **Invite page** (`GET /v1/auth/invitations/:uuid`) | `payoutAccountOnFile: true` when an unclaimed row matches, so the page can mention it before they accept. No account id or PayPal address is shown before acceptance. |
| **Onboarding payload** | A `legacyPayout` object: `{ stripeLinked, paypalEmailHint, primaryMethod }`. `paypalEmailHint` is masked, e.g. `s•••@example.com`. The `payout_method` checklist detail is one of: "Your Stripe account from MakeXYZ is linked"; "…is linked. Finish your details with Stripe" (when Stripe needs more information); "You were paid through PayPal at s•••@example.com. Sign in with PayPal to keep using it". |
| **Admin invitation list and vendor view** | `payoutAccountOnFile` with what's on file (Stripe, PayPal or both), so staff can see who'll be linked before inviting. |

### Vendors who used a different email

If a vendor accepts their invitation with a different email from the legacy one, nothing matches. An admin links it instead:
- `POST /v1/admin/vendors/:uuid/legacy-payout-account` with the legacy email.
- It's admin-only (Google sign-in), refuses a claimed row or a vendor that already has a payout method, claims the row as above, and audits with the admin as the actor.

### After linking

- A vendor whose Stripe account has `payouts_enabled` and is the active provider gets the `payout_method` checklist item complete straight away.
- A vendor whose Stripe account still needs information uses the existing "set up Stripe" button. It reuses the stored `stripe_account_id` and only creates a new onboarding link. Stripe's hosted onboarding works for Custom accounts as well as Express.
- A vendor with both can switch between them later through the existing payout-method endpoints.
- Custom accounts have no Stripe Express dashboard. If vendors need to see their Stripe payouts, that's a later change.

### Not planned: linking a Stripe account made elsewhere

- Vendors never type or paste an account id: payouts could then be pointed at someone else's account. That's the rule in `stripe_connect_service.ts`, and the import keeps it because ids come only from our own export and are verified against our platform.
- An Express account created by another platform belongs to that platform and can't be moved to ours.
- A vendor's own Standard Stripe account could only be linked through Stripe's OAuth flow for Standard accounts. That would be a separate kind of account with its own payout handling, and isn't needed for the migration. Revisit only if vendors ask for it.

### Startup check: the server won't start until the import has run

**Why:** the import must run before vendors are invited, or migrated vendors would accept their invitations with nothing linked. Blocking the server makes that impossible to forget.

**How it knows the import has run:** `legacy_payout_accounts` has at least one row. No separate log table is needed, because the import runs once and inserts everything in one transaction. The table is either empty (not run, or a failed run) or holds the whole import.

**The check:** a new preload, `start/legacy_import_check.ts`, calls `assertLegacyPayoutImportDone()`.
- It's registered in `adonisrc.ts` with `environment: ['web']`, the same pattern as `start/material_defaults.ts`. So it only blocks the HTTP server.
- Migrations, the import command itself and the test suite run as `console` or `test` and aren't blocked. Without this, the import could never run, because the command boots the app too.
- If `legacy_payout_accounts` is empty, boot fails with an error naming what to do: "The legacy payout import hasn't run. Run `node ace legacy:import-payout-accounts <export.json>` before starting the server."
- **Where it applies:** controlled by a new optional env variable, `LEGACY_PAYOUT_IMPORT_REQUIRED` (boolean). Unset means required in production and not required elsewhere, so developers and fresh local databases aren't blocked. Set it to `true` to enforce it locally, or `false` to switch it off.

**Deploy order** (ECS, see the hosting notes): the new web tasks won't pass their health check until the import has run, so the first deploy with this change is:
1. run migrations as a one-off task;
2. run the import as a one-off task, with the export file available to it;
3. then roll the web service.

If the web service is rolled first, the new tasks fail to start and ECS keeps the previous ones running. Nothing breaks, but the deploy doesn't finish until steps 1 and 2 are done.

**Limitation:** an export with no usable rows (every row skipped) leaves the table empty, so the server stays blocked. That's deliberate: an empty import almost certainly means a bad export. To start anyway, set `LEGACY_PAYOUT_IMPORT_REQUIRED=false`.

**Open question:** keep the check permanently, or remove it once all legacy vendors are migrated. It's one preload line in `adonisrc.ts` either way.

---

## Tests

- Tax: each country/form/classification combination, upload with no address, address moved to another country.
- Agreement version required: env validation fails without `VENDOR_AGREEMENT_VERSION` (or with an empty value); the removed "not configured" paths are gone from the tests.
- Effective date: early acceptance, gate before and after the date, new vendors must sign the upcoming version, invalid env value.
- Stripe country (as built after the US-only change): US account created; non-US countries and a missing address refused; moving abroad flags the payout method until PayPal is connected; moving back clears it.
- Legacy payout accounts (fake Stripe and PayPal clients):
  - import: Stripe accounts not on our platform dropped and reported while the rest of the row imports; duplicate emails and Stripe accounts in the file skipped; refuses to run when the table already has rows; a failure part-way leaves the table empty;
  - accepting an invitation claims the row in the same transaction, for a new user and for a signed-in existing account; a claimed row isn't claimed again;
  - active provider: Stripe when primary is Stripe, unset when primary is PayPal;
  - PayPal sign-in: matching email sets `paypal_confirmed_at`; a different verified account still connects and the mismatch is audited; the legacy address is never a payout destination;
  - invitation email unchanged; invite page shows only `payoutAccountOnFile`; onboarding shows the masked PayPal hint; no Stripe id is exposed;
  - admin manual link: refused for a claimed row or a vendor with a payout method;
  - a payouts-enabled Stripe account as the active provider completes `payout_method`.
- Startup check: `assertLegacyPayoutImportDone()` throws when `legacy_payout_accounts` is empty and passes when it has rows; respects `LEGACY_PAYOUT_IMPORT_REQUIRED` and the production default. (The preload itself isn't loaded in the test environment.)
- Job (with `mail.fake()`):
  - recipients: active/suspended vendors on an old or no version; onboarding/pending-review vendors only if they accepted the previous version;
  - one notice per version; nothing once the vendor accepts;
  - date moved earlier → `date_moved_earlier` email and the reminder reset; date moved later → nothing; date removed after a notice → counts as earlier;
  - reminder 5 days out, once, skipped if the notice went out inside the window;
  - a send failure records nothing and is retried on the next run.

---

## Build steps

1. Tax form matched to the vendor's country (section 1).
2. `VENDOR_AGREEMENT_VERSION` required in every environment, and the "not configured" code paths removed (section 2).
3. `VENDOR_AGREEMENT_EFFECTIVE_AT` and the effective-date rules in `hasCurrentAgreement` (section 3).
4. Migration for `vendors.agreement_notified_version`, `agreement_notified_effective_at` and `agreement_reminded_version`, then schema regeneration (section 4).
5. `config/vendor_agreement.ts` with `reminderDaysBefore: 5` (section 4).
6. `AgreementUpdateNotification` mail with `notice`, `date_moved_earlier` and `reminder` variants (section 4).
7. `NotifyAgreementUpdate` job, scheduled hourly in `start/scheduler.ts` (section 4).
8. Migrations for `vendors.stripe_account_country` and the `legacy_payout_accounts` table, then schema regeneration (sections 5 and 6; can share step 4's regeneration).
9. Non-US Stripe accounts: country and recipient agreement, `config/payouts.ts` country list, the moved-country check (section 5).
10. Legacy payout accounts (section 6): the import command, claiming in `acceptInvitation`, the PayPal email check in `completePaypalConnect`, the invite page and onboarding fields, and the admin manual link.
11. Startup check: `start/legacy_import_check.ts` (web only), `LEGACY_PAYOUT_IMPORT_REQUIRED` in `start/env.ts` and `.env.example`, and the deploy order in the docs (section 6).
12. Update `docs/VENDOR_ONBOARDING.md` and `docs/DATABASE_FLOW.md` (payout rails): checklist tables, gating table, agreement versions, tax endpoint, payout method, env table, emails table, and the job.
13. Align sections 5.4 and 11.6 of the draft vendor agreement with what's built.

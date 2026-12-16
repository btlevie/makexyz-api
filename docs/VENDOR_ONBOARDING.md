# Vendor Onboarding

How a manufacturer goes from "MakeXYZ wants to work with them" to "receiving orders". This is the reference for changing the flow and for building its frontend. Update it in the same PR as any change to invitations, vendor onboarding, or vendor gating.

For the order/payout lifecycle a live vendor takes part in, see [DATABASE_FLOW.md](./DATABASE_FLOW.md).

---

# Overview

## Why onboarding exists

A vendor only works if a set of records exist around it:

* **What they offer**, each approved by an admin:
  * **Printing technology capabilities** (`fdm`, `sla`, `sls`). These drive order routing and whether a quote is fulfillable.
  * **Services** (`design`, `scanning`, `cnc`). These are found in the directory and quoted through manual quotes.

  A vendor needs at least one of the two. A vendor that doesn't print needs no technology.
* **A ready payout method.** Required to accept an order or send a manual quote.
* **A payout rate for every material they'll print.** Required to accept an instant order. A vendor with no approved technology has none to set.
* **Business records:** a business address, a signed vendor agreement, and tax forms.

Without a gate, a half-set-up vendor would still count as "capable". That makes quotes look fulfillable and pushes orders into the preferred window for a vendor who can't actually accept them. Onboarding collects everything up front, and **only active vendors with approved capabilities count** for routing, acceptance, and access to instant-quote projects. Likewise only **approved services** are listed in the directory.

## Who does what

| Actor | Does |
|---|---|
| Admin | Invites the vendor. Reviews the submission: approves capabilities and services, verifies tax forms, sets payout rates. Activates, suspends, and reinstates. |
| Vendor | Accepts the invitation (chooses a password, or signs in to an existing account). Fills in the profile, business address, capabilities and/or services, agreement, tax forms, and payout method. Submits for review. |

## Two separate stages

1. **Invitation** (`invitations` table). The invitee proves they received the link. Accepting creates the `vendors` row (or, for an admin invite, the `admins` row) in one transaction:
   * **No account with that email yet:** the invitee chooses a password, and accepting creates the `users` row too.
   * **An existing account** (for example a customer who also wants to sell): the invitee must be **signed in as that account**. The record is attached to it and no password is set or changed. The signed link proves the mailbox; the session proves the account.

   The link was emailed to that address, so the user's `email_verified_at` is set if it wasn't already: no separate email verification is needed.

   **Admin invites are different.** They must be to an `ADMIN_GOOGLE_DOMAIN` address (otherwise `422`), and they are accepted by signing in to the admin portal with that Google account (`GET /v1/admin-auth/google/redirect`, see `admin_auth_controller.ts`), not on the invite page: `POST /v1/auth/invitations/:uuid/accept` returns `409 { code: 'admin_use_google' }` for an admin invite. Google proves the mailbox. A new admin's `users` row gets an unusable random password, because admins sign in with Google.
2. **Vendor onboarding** (`vendors.status`). The account exists and is logged in. The vendor completes their checklist, then an admin reviews and activates.

There is no half-created user: `users.password` is never null, because a new user doesn't exist until the invitee chooses one.

**Identity comes from records, not a role column.** A user is a customer if they have a `customers` row, a vendor if they have a `vendors` row (one user can be both), and an admin if they have an active `admins` row (`app/services/identity_service.ts`). A user never fulfils their own order: see "Same person on both sides".

---

# State machines

## Invitation

Status is **derived**, not stored: it comes from `accepted_at`, `revoked_at`, and `expires_at`.

```mermaid
stateDiagram-v2
    [*] --> pending: admin POST /v1/admin/invitations
    pending --> accepted: invitee POST /v1/auth/invitations/:uuid/accept
    pending --> revoked: admin POST /v1/admin/invitations/:uuid/revoke
    pending --> expired: expires_at passes
    expired --> pending: admin POST /v1/admin/invitations/:uuid/resend
    pending --> pending: admin resend (new link, expiry pushed out)
```

## Vendor (`vendors.status`)

```mermaid
stateDiagram-v2
    [*] --> onboarding: invitation accepted
    onboarding --> pending_review: vendor POST /v1/vendor/onboarding/submit
    pending_review --> active: admin POST /v1/admin/vendors/:uuid/activate
    active --> suspended: admin POST /v1/admin/vendors/:uuid/suspend
    suspended --> active: admin POST /v1/admin/vendors/:uuid/reinstate
```

## Capability (`vendor_technology_capabilities.status`)

```mermaid
stateDiagram-v2
    [*] --> requested: vendor PUT /v1/vendor/onboarding/capabilities
    requested --> approved: admin PATCH .../capabilities/:technology
    requested --> rejected: admin PATCH .../capabilities/:technology
    approved --> rejected: admin PATCH (withdraw)
    rejected --> requested: vendor lists it again
    approved --> [*]: vendor drops it from the list
```

`is_preferred` is admin-only, and it's forced off when a capability isn't approved.

## Service (`vendor_services.status`)

The same review as capabilities, for design, scanning and CNC (`vendor_onboarding_service.ts#reviewService`).

```mermaid
stateDiagram-v2
    [*] --> requested: vendor PUT /v1/vendor/profile/services
    requested --> approved: admin PATCH .../services/:service/review
    requested --> rejected: admin PATCH .../services/:service/review
    approved --> rejected: admin PATCH (withdraw)
    rejected --> requested: vendor lists it again
```

* Unlike a capability, a service the vendor leaves out isn't deleted. It's switched off (`active = false`) and keeps its review status, so listing it again doesn't need another review unless it was rejected. Editing the rate or description doesn't need one either; the description is moderated instead.
* Separately, an admin can turn an approved service off (`admin_disabled_at`, `PATCH /v1/admin/vendors/:uuid/services/:service`), and the vendor can't turn it back on.
* A service counts as **offered** while it's switched on and not turned off by an admin. It's **listed** in the directory (search, profiles, similar vendors) only when it's also `approved` (`VendorService#isListed`, `whereServiceListed`).

## Tax document (`vendor_tax_documents`)

```mermaid
stateDiagram-v2
    [*] --> uploaded: vendor PUT /v1/vendor/onboarding/tax
    uploaded --> verified: admin POST .../tax/verify
    uploaded --> rejected: admin POST .../tax/reject
```

Every upload is a new row, and the **latest row is the current document**. Re-uploading after a rejection, or at any time, starts a fresh `uploaded` document.

---

# Frontend routing rules

## Invitation page

1. The invitee opens `${ACCOUNT_INVITE_URL}?link=<url-encoded signed API path>` from their invitation email (`app/mails/invitation_notification.ts`, sent on create and every resend). If that email fails to send, the admin API returns the same URL as `inviteUrl` so the admin can pass it on by hand.
2. The page reads `link` and **GETs it as-is** against the API: `GET /v1/auth/invitations/:uuid?signature=…` (the expiry is sealed inside the signature).
   * `200`: prefill the form. `email` is read-only and `role` is shown for context. Keep `data.acceptUrl`. If `data.existingAccount` is `true`, the email already has an account: show "sign in to accept" instead of the password form.
   * `403`: the link is invalid or tampered with ("This link is invalid").
   * `410`: `reason` is `expired`, `revoked`, or `accepted` ("ask MakeXYZ for a new invite" / "already set up, log in").
3. On submit, **POST to `data.acceptUrl` exactly as given**:
   * new account: `{ fullName?, password, passwordConfirmation }`;
   * existing account: `{}`, sent with the signed-in session. `401 { code: 'sign_in_required' }` means sign them in first and retry; `403` means they're signed in as a different account; `403 { code: 'account_suspended' }` means the account is suspended.

   `acceptUrl` is separately signed and valid for 1 hour, so a page left open longer than that must re-fetch step 2.
4. On `200`, the user is logged in (web session cookie); a vendor invite puts the session in the **vendor** role. Route them using the rules below.

The frontend never builds or edits these URLs. It only passes along what the server produced.

## After login / accept

`GET /v1/account/profile`, `POST /v1/auth/login` and the invitation accept response all return the user with:

```json
"vendor": { "uuid": "…", "status": "onboarding", "onboardingComplete": false }
```

`vendor` is `null` for users with no vendor record. The user also carries:

* `availableRoles`: one role per record. `['customer', 'vendor']` with both a customer and a vendor record; `['vendor']` with only a vendor record; otherwise `['customer']`. Show a role switcher only when there are two.
* `activeRole`: the role this session acts in (`customer` or `vendor`). A session acts in **one role at a time**. Login picks `vendor` for a vendor with no customer record and `customer` otherwise; `POST /v1/auth/login` takes an optional `role` to land straight in one. Switch with `PUT /v1/account/role` `{ role }` (`403 { code: 'role_not_available' }` without the record).

A vendor-only account gets its customer side by **linking orders it placed under its email** (as a guest checkout): `POST /v1/account/guest-claims` emails a signed link, and confirming it (`POST` the signed path, signed in) creates the customer record and moves those orders over. Both work in either role. After that the account has both records, and the switcher appears.
* `suspended`: the whole account is suspended (see "Suspended vendors").

Vendor routes (`/v1/vendor/*`) need the vendor role, and the customer's own routes (`/v1/account/quotes|orders|addresses`, inquiries, ratings) need the customer role. The wrong role gets `403 { code: 'wrong_role', requiredRole }`: offer to switch. Conversations list the active role's threads only.

| `vendor.status` | `onboardingComplete` | Send the user to |
|---|---|---|
| `onboarding` | any | Onboarding checklist (`GET /v1/vendor/onboarding`) |
| `pending_review` | any | "Under review" page. The checklist stays editable (e.g. a rejected tax document or capability to fix). |
| `active` | `true` | Vendor dashboard |
| `active` | `false` | Vendor dashboard, with a blocking banner for the incomplete item. In practice that's a new agreement version to re-accept, or a payout method needing attention. The vendor can't accept new orders until it's fixed. |
| `suspended` | any | Vendor dashboard in read-only mode, with a suspension banner (`suspensionReason`). Accepted orders can still be produced and shipped. |

The redirect is only UX. The backend enforces every rule itself (see "What the gates check").

---

# Checklists

Both checklists are computed on the fly by `app/services/vendor_onboarding_service.ts`; nothing is stored. Each item is `{ key, complete, detail }`, where `detail` explains what's missing when `complete` is `false`.

## Vendor checklist (the vendor completes these)

`onboardingComplete` is `true` when every item here is complete. Submitting for review requires it.

| key | Complete when | Fixed with |
|---|---|---|
| `profile` | `displayName` and `legalName` are set | `PATCH /v1/vendor/onboarding/profile` |
| `address` | A **default** vendor address exists | `POST /v1/vendor/addresses` with `isDefault: true` (or `PATCH` an existing one) |
| `capabilities` | Something is offered: at least one capability is `requested` or `approved`, **or** at least one offered service is `requested` or `approved` | `PUT /v1/vendor/onboarding/capabilities` or `PUT /v1/vendor/profile/services` |
| `agreement` | `agreementVersion` equals the current `VENDOR_AGREEMENT_VERSION`, even before its effective date (see Agreement versions) | `POST /v1/vendor/onboarding/agreement` |
| `tax` | A default business address exists, `taxClassification` is set, the latest tax document isn't rejected, and the form fits the address's country (see Tax documents) | `PUT /v1/vendor/onboarding/tax` |
| `payout_method` | The payout method is ready (Stripe payouts enabled, or PayPal connected, with no `payoutMethodError`). The detail names what's left with legacy payout details, and says to use PayPal outside the US | `/v1/vendor/payout-method/*` |

## Admin checklist (the admin completes these during review)

Activation requires **both** checklists to be complete.

| key | Complete when | Fixed with |
|---|---|---|
| `capabilities_reviewed` | At least one capability or offered service is `approved`, and no capability or offered service is still `requested` | `PATCH /v1/admin/vendors/:uuid/capabilities/:technology`, `PATCH /v1/admin/vendors/:uuid/services/:service/review` |
| `tax_verified` | The latest tax document is verified | `POST /v1/admin/vendors/:uuid/tax/verify` |
| `payout_rates` | A payout rate exists for every material whose technology the vendor is approved for. Complete with no approved technology: services are paid through manual quotes (line total less commission), not rates. | `PUT /v1/admin/vendors/:uuid/payout-rates` |

`payout_rates` is the same rule acceptance applies per order (`computePayoutBreakdown`), checked ahead of time so an active vendor never hits "no payout rate for PLA" on their first order.

## Optional checklist: the public directory profile

`optionalChecklist` in the onboarding payload. It is **never** part of `onboardingComplete`, and it never blocks submitting or activation. But a vendor appears in the public directory, and can receive inquiries, only once it's done (see "What the gates check" below).

| key | Complete when | Fixed with |
|---|---|---|
| `public_profile` | A profile slug and a bio are set, and the profile is published | `PATCH /v1/vendor/profile` |
| `accepting_inquiries` | `acceptingInquiries` is on | `PATCH /v1/vendor/profile` |

---

# Endpoint reference

All responses use the standard `{ data: … }` envelope. Auth values:
* **signed**: public, but the URL must carry a valid signature for purpose `invitation`
* **vendor**: a logged-in user with role `vendor` who has a vendor record
* **admin**: a logged-in user with role `admin`

## Invitation (public)

| Method & path | Auth | Body | Response | Errors |
|---|---|---|---|---|
| `GET /v1/auth/invitations/:uuid` | signed | – | `{ invitation: { uuid, email, role, expiresAt }, acceptUrl, existingAccount, payoutAccountOnFile }` (`payoutAccountOnFile`: legacy payout details will be linked on acceptance) | `403` bad signature, `404`, `410 { reason }` |
| `POST /v1/auth/invitations/:uuid/accept` | signed (+ session for an existing account) | new account: `{ fullName?, password, passwordConfirmation }`; existing account: `{}` | `{ user }`, and logged in | `401 { code: 'sign_in_required' }`, `403` bad signature / wrong account / `account_suspended`, `404`, `410 { reason }`, `409` the account already has the record, `422` validation (a new account needs a password) |

## Invitations (admin)

| Method & path | Body / query | Response | Errors |
|---|---|---|---|
| `POST /v1/admin/invitations` | `{ email, role: 'vendor' \| 'admin' }` | `{ invitation, existingAccount, emailSent, inviteUrl? }` | `409 { error, vendorUuid }` the account already has the record, `422` (including an admin invite off `ADMIN_GOOGLE_DOMAIN`) |
| `GET /v1/admin/invitations` | `?status=pending\|accepted\|revoked\|expired` | `[invitation]` | – |
| `POST /v1/admin/invitations/:uuid/resend` | – | `{ invitation, emailSent, inviteUrl? }` | `404`, `409` already accepted/revoked |
| `POST /v1/admin/invitations/:uuid/revoke` | – | `invitation` | `404`, `409` already accepted/revoked (a pending or expired invite can be revoked) |

The admin `invitation` shape is `{ uuid, email, role, status, expiresAt, lastSentAt, acceptedAt, revokedAt, createdAt, payoutAccountOnFile: { stripe, paypal } | null, invitedBy: { uuid, fullName, email } | null }`. `payoutAccountOnFile` is set for a pending vendor invitation whose email has unclaimed legacy payout details (see Legacy payout accounts). The invitation email never mentions them.

Posting the same email and role while a pending invite exists returns that invite with a fresh link. It doesn't create a duplicate.

Create, a repeated create, and resend all email the invitee. The email is best-effort: `emailSent` says whether it went out, and `inviteUrl` (the invite page URL with the signed link) is returned **only when it didn't**, so the admin can resend or share it by hand. A vendor invite's email links to the invite page, and tells an existing account to sign in to accept. An admin invite's email links to the admin portal (`ADMIN_APP_URL`), because admin invites are accepted by Google sign-in there; with `ADMIN_APP_URL` unset it isn't sent (`emailSent: false`). Likewise a vendor invite isn't emailed with `ACCOUNT_INVITE_URL` unset (outside production): the admin gets the bare signed path back instead, which a mail client would turn into a dead `http:///…` link.

## Onboarding (vendor)

Every endpoint returns the **onboarding payload**:

```
{ uuid, status, displayName, legalName, phone, taxClassification,
  submittedAt, activatedAt, suspendedAt, suspensionReason,
  agreement: { currentVersion, effectiveAt, acceptedVersion, acceptedAt },
  capabilities: [{ technology, status, isPreferred, reviewedAt }],
  services: [{ service, status, active, disabledByAdmin, reviewedAt }],
  taxDocument: { uuid, formType, originalName, status, rejectedReason, createdAt } | null,
  payoutOptions: { businessCountry, availableProviders: ('stripe'|'paypal')[] },
  legacyPayout: { stripeLinked, paypalEmailHint, paypalConfirmed, primaryMethod } | null,
  checklist: [{ key, complete, detail }],
  onboardingComplete,
  optionalChecklist: [{ key, complete, detail }] }
```

| Method & path | Body | Notes |
|---|---|---|
| `GET /v1/vendor/onboarding` | – | |
| `PATCH /v1/vendor/onboarding/profile` | `{ displayName?, legalName?, phone? }` | Allowed in any status except `suspended`. The display name is public (the directory), so a change is moderated like the rest of the profile: `422 { error, code: 'moderation_blocked' }`, with nothing saved, if it's blocked. |
| `PUT /v1/vendor/onboarding/capabilities` | `{ technologies: ('fdm'\|'sla'\|'sls')[] }` (may be empty, for a vendor that doesn't print) | Sets the full list. New or previously rejected technologies become `requested`. Approved ones stay approved. Technologies left out are removed. Not allowed while `suspended`. |
| `POST /v1/vendor/onboarding/agreement` | `{ version }` | `version` must equal the current version (`422` otherwise). Records the version, time, and client IP. |
| `PUT /v1/vendor/onboarding/tax` | multipart: `taxClassification`, `formType` (`w9\|w8ben\|w8bene`), `file` (PDF, ≤ 10 MB) | Creates a new tax document and replaces the "current" one. `422 { error, code }`: `address_required` (no default business address) or `tax_form_mismatch` (the form or classification doesn't fit the address's country) |
| `POST /v1/vendor/onboarding/submit` | – | `onboarding → pending_review`. `409` from any other status, `422 { checklist }` if the vendor checklist is incomplete. |

**Reused, unchanged:**
* `/v1/vendor/addresses` (CRUD). The `address` item needs a default one. Its country decides the tax form and the payout providers.
* `/v1/vendor/payout-method/*` (Stripe / PayPal connect). `POST …/stripe/onboarding` answers `422 { error, code }` with `address_required` (no default business address) or `country_unsupported` (the business isn't in the US: use PayPal).

`effectiveAt` is when the current agreement version starts gating orders and quotes, or `null` when it already does. `payoutOptions.availableProviders` is both providers when there's no address yet. `paypalEmailHint` is masked (`s•••@example.com`).

## Vendor review (admin)

`vendor` below is the **admin vendor payload**: the onboarding payload plus `{ user: { uuid, email, fullName }, adminChecklist, activatedBy }`.

| Method & path | Body / query | Response | Errors |
|---|---|---|---|
| `GET /v1/admin/vendors` | `?status=` | `[vendor]` | – |
| `GET /v1/admin/vendors/:uuid` | – | `vendor` | `404` |
| `PATCH /v1/admin/vendors/:uuid/capabilities/:technology` | `{ status: 'approved'\|'rejected', isPreferred? }` | `vendor` | `404` (not requested by the vendor), `422` |
| `PATCH /v1/admin/vendors/:uuid/services/:service/review` | `{ status: 'approved'\|'rejected' }` | `vendor` | `404` (not listed by the vendor), `422` unknown service |
| `GET /v1/admin/vendors/:uuid/tax/document` | – | `{ url, expiresInSeconds }` (a short-lived S3 download link) | `404` no document |
| `POST /v1/admin/vendors/:uuid/tax/verify` | – | `vendor` | `404`, `409` already verified/rejected |
| `POST /v1/admin/vendors/:uuid/tax/reject` | `{ reason }` | `vendor` | `404`, `409` |
| `POST /v1/admin/vendors/:uuid/activate` | – | `vendor` | `409` not `pending_review`, `422 { checklist, adminChecklist }` |
| `POST /v1/admin/vendors/:uuid/suspend` | `{ reason }` | `vendor` | `409` not `active` |
| `POST /v1/admin/vendors/:uuid/reinstate` | – | `vendor` | `409` not `suspended` |
| `POST /v1/admin/users/:uuid/suspend` | `{ reason }` | `{ uuid, email, fullName, suspendedAt, suspensionReason, customerUuid, vendor, isAdmin }` | `404`, `409` already suspended |
| `POST /v1/admin/users/:uuid/reinstate` | – | same | `404`, `409` not suspended |

Suspension is **account-wide** (`app/services/account_suspension_service.ts`): suspending a vendor suspends its user, and suspending a user suspends their vendor record too. The user endpoints are for accounts with no vendor record.

**Reused, unchanged:** `GET/PUT /v1/admin/vendors/:uuid/payout-rates` and `PATCH /v1/admin/vendors/:uuid` (payout hold days).

## Public profile (vendor)

The directory side of the vendor record (`docs/plans/manual_quotes.md`, section 2). Every write returns the **profile payload**:

```
{ uuid, displayName, profileSlug, bio, acceptingInquiries, publishedAt,
  moderationStatus: 'approved' | 'pending_review' | 'rejected',
  listed, notListedBecause: string[],
  location: { city, state, country, geocodeStatus },
  rating: { average, count }, responseRate, responseTime,
  services: [{ service, status, active, disabledByAdmin, rate, rateUnit, description }],
  indicativePrices: [{ materialUuid, materialName, pricePerCm3 }],
  images: [{ uuid, kind, status, rejectReason, position, url, thumbnailUrl }] }
```

`notListedBecause` holds any of `vendor_not_active`, `not_accepting_inquiries`, `not_published`, `text_in_review` and `text_rejected`. None of the writes are allowed while `suspended` (`409`).

| Method & path | Body | Notes |
|---|---|---|
| `GET /v1/vendor/profile` | – | |
| `PATCH /v1/vendor/profile` | `{ displayName?, profileSlug?, bio?, acceptingInquiries?, published? }` | `profileSlug` is 3–60 lowercase letters, digits and inner hyphens. Reserved words are `422`, a taken slug `409`. `published: true` needs a display name, and generates a slug from it if none is set. Text is moderated before saving (below). |
| `PUT /v1/vendor/profile/services` | `{ services: [{ service: 'design'\|'scanning'\|'cnc', rate?, rateUnit?: 'hour'\|'project', description? }] }` | The full set offered beyond printing (printing comes from approved capabilities). New or previously rejected services become `requested` and wait for an admin's review (see "Service" above); requested and approved ones keep their status. Services left out are switched off. A service an admin turned off stays off. Descriptions are moderated. Only `approved` services appear in the directory. |
| `PUT /v1/vendor/profile/prices` | `{ prices: [{ materialUuid, pricePerCm3 }] }` | Indicative, non-binding prices behind the `$`–`$$$$` `priceTier`. Replaces the full set. |
| `POST /v1/vendor/profile/images` | `{ kind: 'profile'\|'portfolio', fileName, sizeBytes }` | `201 { image, uploadUrl }`, a presigned PUT into quarantine. PNG, JPEG or WebP, up to 10 MB, and up to 12 portfolio images (`409` beyond). |
| `POST /v1/vendor/profile/images/:uuid/complete` | – | Call after the PUT. Queues the checks: malware scan, re-encode, Rekognition, and text in the image. The image is public only once `approved`. A newly approved profile photo replaces the old one. |
| `PUT /v1/vendor/profile/images/order` | `{ uuids }` | Every portfolio image, once each, in display order |
| `DELETE /v1/vendor/profile/images/:uuid` | – | `204` |

**Moderation of profile text.** The display name, bio and service descriptions go through the same pipeline as messages (`content_moderation_service.ts`):
* A block is refused with `422 { error, code: 'moderation_blocked' }` and nothing is saved.
* Anything a person must check is saved with `moderationStatus: 'pending_review'`, as is every edit by a vendor whose messaging is restricted. That keeps the vendor out of the directory until a moderator approves the `vendor_profile` case.
* A moderator blocking the case sets `rejected`, and the vendor edits the text to resubmit.
* An edit closes any earlier open case on the profile.

## Public profile (admin)

| Method & path | Body | Response | Errors |
|---|---|---|---|
| `GET /v1/admin/vendors/:uuid/profile` | – | profile payload | `404` |
| `POST /v1/admin/vendors/:uuid/profile/unpublish` | `{ reason? }` | profile payload | `404` |
| `PATCH /v1/admin/vendors/:uuid/services/:service` | `{ active, reason? }` | profile payload | `404`, `422` not offered. Turns an approved service off or back on; approving a requested one is the review endpoint above. |
| `GET /v1/admin/vendor-images/:uuid` | – | `{ uuid, kind, status, rejectReason, moderationDetails, url }` (a 5-minute link) | `404` |
| `POST /v1/admin/vendor-images/:uuid/reject` | `{ reason? }` | `204` | `404` |

Profile text and images waiting for a person are approved or blocked through the moderation queue: `POST /v1/admin/moderation/cases/:uuid/approve` or `/block` on the `vendor_profile` or `vendor_image` case.

---

# Rules and edge cases

## Existing email at invite time

Emails are compared case-insensitively (stored trimmed and lowercased).

| Existing | Result |
|---|---|
| An account without the record being invited for (e.g. a customer, for a vendor invite) | Invited. On accept, the record is attached to that account (the invitee signs in; no password). The admin response says `existingAccount: true`. |
| An account that already has a vendor record (vendor invite) | `409` "already a vendor", with `vendorUuid` |
| An account that already has an active admin record (admin invite) | `409` "already an admin". A revoked admin record is reactivated on accept (Google sign-in) instead. |
| An admin invite to an address off `ADMIN_GOOGLE_DOMAIN` | `422` |
| A pending invite for the same email and role | Returns the existing invite with a fresh link (same as resend) |

Accept re-checks the email inside its transaction. If someone signed up with that email in the meantime, accept needs them signed in as that account (`401 sign_in_required` otherwise); if the account has meanwhile been given the record, accept returns `409` and nothing is created. Guest-checkout `customers` rows (no user) never conflict.

## Invitation links

* **Signed** with AdonisJS signed URLs (`signedUrlFor`, purpose `invitation`), valid for **7 days**. The signature covers the path and query, so a signature for the show URL can't be reused on the accept URL.
* **Single-use and revocable** because state lives in the invitation row, not the signature. Both endpoints refuse unless the row is pending: not accepted, not revoked, and `expires_at` in the future.
* **Resend** pushes `expires_at` out another 7 days and returns a new link. Earlier links for the same invite keep working until they expire, since they all point to the same pending row.
* **Role and email come from the row**, never from the request. The accept body only carries the name and password (for a new account).
* The link carries **no email or other personal data**, only the invite uuid and signature.

## Suspended vendors

Suspension is account-wide: the vendor's user is suspended too (`users.suspended_at`), so switching to the customer role doesn't get around it. In the customer role a suspended account can't pay, create quotes, start inquiries or claim guest orders (`403 { code: 'account_suspended' }`). Messaging restrictions and suspensions also follow the user across both of their records.

* Can't accept new orders, and don't count for routing or quote fulfillability.
* **Can** still work on orders they already accepted: production updates, ready-to-ship, shipping labels. They keep project access so they can.
* Their payouts keep flowing for work already done.
* Onboarding edits (profile, capabilities) are blocked until they're reinstated.
* They keep messaging access to their conversations, so they can finish accepted orders. They stop receiving new inquiries, since inquiries go only to **active** vendors.

## Agreement versions

* The current version is `VENDOR_AGREEMENT_VERSION`. It's **required in every environment**: the app doesn't start without it. The text lives on the frontend (`makexyz-app/app/agreements/versions/<version>.md`), keyed by version. Never edit a version vendors may have accepted; publish a new one.
* `VENDOR_AGREEMENT_EFFECTIVE_AT` (optional ISO date, read as UTC; an invalid value fails boot) is when that version starts to count. Unset means at once.
* `hasCurrentAgreement` (what `acceptOrder` and sending a manual quote check): the vendor accepted the current version, **or** it's before the effective date and they accepted an earlier one. A vendor who never accepted any version is never covered.
* The `agreement` checklist item always asks for the current version, even before its effective date: new vendors sign the new terms straight away, and existing vendors can accept early. **Active vendors stay active** after a bump, and their accepted orders are unaffected.
* To publish a version: add its file to the frontend, then set `VENDOR_AGREEMENT_VERSION` and `VENDOR_AGREEMENT_EFFECTIVE_AT` together. The draft agreement promises at least 30 days' notice.

### Re-acceptance emails

`NotifyAgreementUpdate` (`app/jobs/notify_agreement_update.ts`, hourly) calls `sendAgreementNotices` (`app/services/agreement_notice_service.ts`). Links go to `VENDOR_AGREEMENT_URL`; nothing is sent while it's unset.

* **Who:** active and suspended vendors not on the current version, and onboarding or pending-review vendors who accepted an earlier version. Onboarding vendors who never accepted one aren't emailed: their checklist asks.
* **What**, at most one email per vendor per run, the first that applies:
  1. `notice`: once per version.
  2. `date_moved_earlier`: the effective date is now earlier than the one they were told (removing the date counts). A later date sends nothing, and the date they were told stays.
  3. `reminder`: once, `reminderDaysBefore` (5, `config/vendor_agreement.ts`) days before the effective date. A notice or new date that went out inside that window counts as the reminder.
* **State** on the vendor, written only after a send succeeds (so a failed send is retried next run): `agreement_notified_version`, `agreement_notified_effective_at`, `agreement_reminded_version`.
* A first notice sent less than `minimumNoticeDays` (30) before the effective date logs a warning. It's not enforced.

## Tax documents

* PDF only, at most 10 MB, stored on the private `s3` disk at `tax-forms/${vendorUuid}/${documentUuid}.pdf` (`taxFormStorageKey`, prefix in `config/storage.ts`). That's a top-level prefix of its own, outside the project files' `S3_FILE_STORAGE_KEY`, so the bucket policy can restrict tax forms separately. Each document row stores its key, so changing the prefix only affects new uploads.
* Admins download through a short-lived (5-minute) signed S3 link (`GET …/tax/document`). The storage key never appears in API payloads, and the vendor-facing API has no download endpoint.
* Stripe Express collects tax information itself. The upload is still required for every vendor, so MakeXYZ has one consistent record regardless of payout rail.
* **The form must fit the country of the default business address**, so the upload needs that address first (`422 address_required`):
  * US: a `w9` with a US classification (`individual`, `sole_prop`, `c_corp`, `s_corp`, `partnership`, `llc`).
  * Anywhere else: `w8ben` with `foreign_individual`, or `w8bene` with `foreign_entity`.
  * Anything else is `422 tax_form_mismatch`. If the address later moves to another country, the `tax` item reopens and names the form now needed.

## Payout country

* **Stripe is for US vendors only** (`config/payouts.ts`, `stripeCountries: ['US']`). Vendors whose default business address is anywhere else are paid through PayPal, and the onboarding payload offers them only PayPal.
* Why: a US platform can only send transfers to accounts in Canada, the UK, the EEA and Switzerland, and only under Stripe's `full` service agreement, which can require the `card_payments` capability and make the vendor a merchant in Stripe's eyes. The transfers-only `recipient` agreement can't receive cross-border payouts. Neither fits our model of taking the payment and paying the vendor. Stripe Global Payouts, BILL, Trolley/Tipalti and a bank API (Column) were also considered and set aside for now (licensing, or work we'd own).
* A Stripe account's country is fixed. It's taken from the default business address when the account is created, and stored in `vendors.stripe_account_country`. Transfers are in USD.
* **Moving abroad:** after any vendor address change, `checkStripeCountry` flags a Stripe vendor whose default address is now in another country (`payoutMethodError`: "Your business moved out of your Stripe account's country - connect PayPal to keep getting paid"). Acceptance is blocked and payouts are held. Stripe re-enabling payouts doesn't clear it. Connecting PayPal or moving back clears it, and held payouts re-queue.

## Legacy payout accounts

Existing vendors' payout details are carried over from the legacy app (`app/services/legacy_payout_account_service.ts`):

1. **Import, once**, before vendors are invited: `node ace legacy:import-payout-accounts <export.json>` fills `legacy_payout_accounts`, keyed by email. Rows are `{ makerEmail, stripeAccountId, paypalEmail, primaryMethod }`. Every Stripe account is retrieved from Stripe first, and dropped if it can't be or has no `transfers` capability; ids from anywhere else are never trusted. The PayPal email is only a hint. Duplicate emails and Stripe accounts in the file are skipped. Everything goes in one transaction, and the command refuses to run if the table has rows. It never contacts vendors.
2. **Claim:** accepting a vendor invitation for that email copies the Stripe account onto the vendor in the same transaction (id, country, payouts snapshot). `payoutProvider` becomes `stripe` when the legacy primary was Stripe, or there's Stripe and no PayPal; it's left unset when the primary was PayPal. Audited as `payout_account_linked`, source `legacy_import`.
3. **PayPal:** never paid to the legacy address. The checklist shows the masked address and asks the vendor to sign in with PayPal. If the verified PayPal email matches, `paypal_confirmed_at` is set; a different account still connects, and the mismatch is audited.
4. **Different email:** an admin links the row with `POST /v1/admin/vendors/:uuid/legacy-payout-account` `{ email }` (`404` no such row, `409` already linked or the vendor already has a payout account). Audited with source `admin`.

**Startup check:** `start/legacy_import_check.ts` (web only) refuses to start the server while `legacy_payout_accounts` is empty. `LEGACY_PAYOUT_IMPORT_REQUIRED` decides where: unset means production only. First deploy order: migrations, then the import, then roll the web service.

## What the gates check

| Gate | Where | Rule |
|---|---|---|
| Quote fulfillable / order routable | `order_routing_service.ts` `hasAnyCapableVendor` | Some **active** vendor has an **approved** capability for every required technology |
| Preferred routing window | `hasFullyPreferredVendor` | Same, plus `is_preferred` |
| Can this vendor accept this order | `vendorCanAcceptOrder` + `acceptOrder` | Vendor is **active**, on the **current agreement version** (or an earlier one before its effective date), capabilities **approved** (and preferred during the preferred window), payout method ready, and a payout rate for every item's material |
| Project access beyond the owner | `project_grant_service.ts` `canReachAnyProject` / `canReachProject` (`isVendor`) | Admins always. Vendors only in the **vendor role** and when **active or suspended**, never on their own customer account's projects. A manual project: only its own vendor, whatever it offers. An instant-quote project (printing work): only vendors with an **approved technology**, or the vendor holding an order on it. A vendor offering only services never reaches other customers' instant-quote projects. |
| Messaging access | `conversation_access_service.ts` `resolveViewer` | Vendors only in the **vendor role** and when **active or suspended**, and only in their own conversations (an order thread only while the order is still theirs) |
| Same person on both sides | `identity_service.ts` `isSameParty` | A vendor never accepts, is paid for, quotes, or rates an order of their own customer account (including a guest checkout under the vendor user's email), and can't open an inquiry with themselves |
| Receiving new inquiries | `conversation_service.ts` `createInquiry` | Vendor is **listed** (the next row) |
| Directory listing (search, public profile) | `Vendor#isListed` and `vendor_profile_service.ts` `whereListed` | Vendor is **active**, `acceptingInquiries` is on, the profile is **published** (slug set), and its text is **approved**. A suspended vendor disappears from the directory. |

## Directory location

The vendor's public location is the city, state and country of its **default business address**, never the street or coordinates. Whenever a vendor address changes, `GeocodeVendor` (`geocoding_service.ts`):
* copies those fields to the vendor;
* geocodes the city to its Google place ID. `geocodeStatus` is `pending` (no Google key, or no address), `ok`, `not_found` or `failed` (retried);
* caches the city's coordinates in `place_coordinates`, for at most 30 days;
* creates a non-indexable city page for the vendor's city if it has none.

---

# Configuration

| Env var | Purpose |
|---|---|
| `ACCOUNT_INVITE_URL` | Frontend page that handles invitation links. Vendor invitation emails link to `${ACCOUNT_INVITE_URL}?link=…`. |
| `VENDOR_AGREEMENT_VERSION` | **Required.** Current vendor agreement version (e.g. `2026-09-01`), matching a frontend file. Bump it to require every vendor to re-accept. |
| `VENDOR_AGREEMENT_EFFECTIVE_AT` | When that version starts gating orders and quotes (ISO date, UTC). Unset: at once. |
| `VENDOR_AGREEMENT_URL` | Frontend agreement page the re-acceptance emails link to (required in production). Unset: no emails. |
| `LEGACY_PAYOUT_IMPORT_REQUIRED` | Whether the server refuses to start until the legacy payout import has run. Unset: production only. |
| `GOOGLE_GEOCODING_API_KEY` | Locates vendors at city level (Geocoding API and Places API (New)). Unset, vendors stay `geocodeStatus: 'pending'`. |
| `IMAGE_MODERATION` | `rekognition` checks profile images; `disabled` (local) sends every image to a person. |
| `PUBLIC_ASSET_BASE_URL` | The public host for approved images under the bucket's `public/` prefix. Unset, image URLs are short-lived presigned links. |

## Client IP for the agreement

`agreement_accepted_ip` comes from `request.ip()`, which is proxy-aware through `http.trustProxy` in `config/app.ts`. **Never** take the first entry of `X-Forwarded-For`: clients control the leftmost entries.

The API runs on ECS behind an Application Load Balancer. The ALB appends the client IP to `X-Forwarded-For` (default `append` mode) and connects from private VPC addresses. `trustProxy` is a function that trusts loopback and private ranges: 10/8, 172.16/12, 192.168/16, and IPv6 unique-local, including IPv4-mapped forms. That's the same as proxy-addr's `loopback` + `uniquelocal` presets, which the config's string form can't combine. So `request.ip()` returns the client IP the ALB appended. `tests/functional/vendors/onboarding.spec.ts` checks that a forged leading entry is ignored.

**To verify** (tracked as a `TODO(verify)` in `config/app.ts`):
1. Nothing fronts the ALB (CloudFront, API Gateway). If something does, trust one more hop.
2. The ALB's `routing.http.xff_header_processing.mode` is `append`.
3. `routing.http.xff_client_port.enabled` is off.
4. The browser calls the agreement endpoint directly, not through the frontend's server.
5. On a deployed request from a known IP, compare `x-forwarded-for`, the socket address, and `request.ip()`.

---

# Emails still to add

Mail is set up (SES, `app/mails/`). The invitation email and the agreement re-acceptance emails are sent (see Invitations (admin) and Agreement versions above). The emails below aren't built yet. Each is marked with `// TODO(mail):` at the service-level transition that triggers it (`grep -rn "TODO(mail)" app`).

| Trigger | Email |
|---|---|
| Invitation accepted | Welcome email (for vendors: the onboarding steps). Optionally notify the inviting admin. |
| Submitted for review | Notify admins that a vendor is ready for review |
| Capability or service rejected / tax document rejected | Tell the vendor what to fix, including the rejection reason |
| Activated | "You're live" email to the vendor |
| Suspended / reinstated | Tell the vendor, including the suspension reason |
| Payout method error | Tell the vendor to reconnect their payout account |

---

# Changing the flow

| Concern | Owned by |
|---|---|
| Invitation links, accept, existing-email rules | `app/services/invitation_service.ts` |
| Checklists, status transitions, capability/service/tax review, agreement effective date | `app/services/vendor_onboarding_service.ts` |
| Agreement re-acceptance emails | `app/services/agreement_notice_service.ts`, `app/jobs/notify_agreement_update.ts` |
| Payout method, Stripe country | `app/services/vendor_payout_method_service.ts`, `config/payouts.ts` |
| Legacy payout accounts, startup check | `app/services/legacy_payout_account_service.ts`, `start/legacy_import_check.ts` |
| Routing / fulfillability gates | `app/services/order_routing_service.ts` |
| Acceptance gate | `app/services/order_acceptance_service.ts` |
| Project access, admin check | `app/services/project_grant_service.ts` (`isVendor`, `canReachAnyProject`, `canReachProject`, `isAdmin`) |
| Who a user is (customer, vendor, admin), active role, same-party rule | `app/services/identity_service.ts` |
| Account-wide suspension | `app/services/account_suspension_service.ts` |
| Messaging access and inquiries | `app/services/conversation_access_service.ts`, `app/services/conversation_service.ts` |
| Public profile, listing rule, profile moderation | `app/services/vendor_profile_service.ts`, `app/services/content_moderation_service.ts` |
| Profile images | `app/services/vendor_image_service.ts`, `app/services/image_moderator.ts` |
| Directory location | `app/services/geocoding_service.ts` |
| Client IP trust | `config/app.ts` (`trustProxy`) |

Adding a checklist item means adding it to the service's checklist function, to the tables above, and to the frontend checklist UI. **Update this document in the same PR.**

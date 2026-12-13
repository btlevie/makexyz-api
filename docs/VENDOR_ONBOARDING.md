# Vendor Onboarding

How a manufacturer goes from "MakeXYZ wants to work with them" to "receiving orders". This is the reference for changing the flow and for building its frontend. Update it in the same PR as any change to invitations, vendor onboarding, or vendor gating.

For the order/payout lifecycle a live vendor takes part in, see [DATABASE_FLOW.md](./DATABASE_FLOW.md).

---

# Overview

## Why onboarding exists

A vendor only works if a set of records exist around it:

* **Technology capabilities.** These drive order routing and whether a quote is fulfillable.
* **A ready payout method.** Required to accept an order.
* **A payout rate for every material they'll make.** Also required to accept an order.
* **Business records:** a business address, a signed vendor agreement, and tax forms.

Without a gate, a half-set-up vendor would still count as "capable". That makes quotes look fulfillable and pushes orders into the preferred window for a vendor who can't actually accept them. Onboarding collects everything up front, and **only active vendors with approved capabilities count** for routing, acceptance, and vendor project access.

## Who does what

| Actor | Does |
|---|---|
| Admin | Invites the vendor. Reviews the submission: approves capabilities, verifies tax forms, sets payout rates. Activates, suspends, and reinstates. |
| Vendor | Accepts the invitation (chooses a password, or signs in to an existing account). Fills in the profile, business address, capabilities, agreement, tax forms, and payout method. Submits for review. |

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

1. The admin shares `${ACCOUNT_INVITE_URL}?link=<url-encoded signed API path>`. Once mail exists, this link goes in an email instead.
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
| `capabilities` | At least one capability is `requested` or `approved` | `PUT /v1/vendor/onboarding/capabilities` |
| `agreement` | `agreementVersion` equals the current `VENDOR_AGREEMENT_VERSION` | `POST /v1/vendor/onboarding/agreement` |
| `tax` | `taxClassification` is set, and the latest tax document isn't rejected | `PUT /v1/vendor/onboarding/tax` |
| `payout_method` | The payout method is ready (Stripe payouts enabled, or PayPal connected, with no `payoutMethodError`) | `/v1/vendor/payout-method/*` |

## Admin checklist (the admin completes these during review)

Activation requires **both** checklists to be complete.

| key | Complete when | Fixed with |
|---|---|---|
| `capabilities_reviewed` | At least one capability is `approved`, and none are still `requested` | `PATCH /v1/admin/vendors/:uuid/capabilities/:technology` |
| `tax_verified` | The latest tax document is verified | `POST /v1/admin/vendors/:uuid/tax/verify` |
| `payout_rates` | A payout rate exists for every material whose technology the vendor is approved for | `PUT /v1/admin/vendors/:uuid/payout-rates` |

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
| `GET /v1/auth/invitations/:uuid` | signed | – | `{ invitation: { uuid, email, role, expiresAt }, acceptUrl, existingAccount }` | `403` bad signature, `404`, `410 { reason }` |
| `POST /v1/auth/invitations/:uuid/accept` | signed (+ session for an existing account) | new account: `{ fullName?, password, passwordConfirmation }`; existing account: `{}` | `{ user }`, and logged in | `401 { code: 'sign_in_required' }`, `403` bad signature / wrong account / `account_suspended`, `404`, `410 { reason }`, `409` the account already has the record, `422` validation (a new account needs a password) |

## Invitations (admin)

| Method & path | Body / query | Response | Errors |
|---|---|---|---|
| `POST /v1/admin/invitations` | `{ email, role: 'vendor' \| 'admin' }` | `{ invitation, inviteUrl, existingAccount }` | `409 { error, vendorUuid }` the account already has the record, `422` (including an admin invite off `ADMIN_GOOGLE_DOMAIN`) |
| `GET /v1/admin/invitations` | `?status=pending\|accepted\|revoked\|expired` | `[invitation]` | – |
| `POST /v1/admin/invitations/:uuid/resend` | – | `{ invitation, inviteUrl }` | `404`, `409` already accepted/revoked |
| `POST /v1/admin/invitations/:uuid/revoke` | – | `invitation` | `404`, `409` already accepted/revoked (a pending or expired invite can be revoked) |

The admin `invitation` shape is `{ uuid, email, role, status, expiresAt, lastSentAt, acceptedAt, revokedAt, createdAt, invitedBy: { uuid, fullName, email } | null }`.

Posting the same email and role while a pending invite exists returns that invite with a fresh link. It doesn't create a duplicate.

## Onboarding (vendor)

Every endpoint returns the **onboarding payload**:

```
{ uuid, status, displayName, legalName, phone, taxClassification,
  submittedAt, activatedAt, suspendedAt, suspensionReason,
  agreement: { currentVersion, acceptedVersion, acceptedAt },
  capabilities: [{ technology, status, isPreferred, reviewedAt }],
  taxDocument: { uuid, formType, originalName, status, rejectedReason, createdAt } | null,
  checklist: [{ key, complete, detail }],
  onboardingComplete,
  optionalChecklist: [{ key, complete, detail }] }
```

| Method & path | Body | Notes |
|---|---|---|
| `GET /v1/vendor/onboarding` | – | |
| `PATCH /v1/vendor/onboarding/profile` | `{ displayName?, legalName?, phone? }` | Allowed in any status except `suspended`. The display name is public (the directory), so a change is moderated like the rest of the profile: `422 { error, code: 'moderation_blocked' }`, with nothing saved, if it's blocked. |
| `PUT /v1/vendor/onboarding/capabilities` | `{ technologies: ('fdm'\|'sla'\|'sls')[] }` (at least 1) | Sets the full list. New or previously rejected technologies become `requested`. Approved ones stay approved. Technologies left out are removed. Not allowed while `suspended`. |
| `POST /v1/vendor/onboarding/agreement` | `{ version }` | `version` must equal the current version (`422` otherwise). Records the version, time, and client IP. |
| `PUT /v1/vendor/onboarding/tax` | multipart: `taxClassification`, `formType` (`w9\|w8ben\|w8bene`), `file` (PDF, ≤ 10 MB) | Creates a new tax document and replaces the "current" one |
| `POST /v1/vendor/onboarding/submit` | – | `onboarding → pending_review`. `409` from any other status, `422 { checklist }` if the vendor checklist is incomplete. |

**Reused, unchanged:**
* `/v1/vendor/addresses` (CRUD). The `address` item needs a default one.
* `/v1/vendor/payout-method/*` (Stripe / PayPal connect)

## Vendor review (admin)

`vendor` below is the **admin vendor payload**: the onboarding payload plus `{ user: { uuid, email, fullName }, adminChecklist, activatedBy }`.

| Method & path | Body / query | Response | Errors |
|---|---|---|---|
| `GET /v1/admin/vendors` | `?status=` | `[vendor]` | – |
| `GET /v1/admin/vendors/:uuid` | – | `vendor` | `404` |
| `PATCH /v1/admin/vendors/:uuid/capabilities/:technology` | `{ status: 'approved'\|'rejected', isPreferred? }` | `vendor` | `404` (not requested by the vendor), `422` |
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
  services: [{ service, active, disabledByAdmin, rate, rateUnit, description }],
  indicativePrices: [{ materialUuid, materialName, pricePerCm3 }],
  images: [{ uuid, kind, status, rejectReason, position, url, thumbnailUrl }] }
```

`notListedBecause` holds any of `vendor_not_active`, `not_accepting_inquiries`, `not_published`, `text_in_review` and `text_rejected`. None of the writes are allowed while `suspended` (`409`).

| Method & path | Body | Notes |
|---|---|---|
| `GET /v1/vendor/profile` | – | |
| `PATCH /v1/vendor/profile` | `{ displayName?, profileSlug?, bio?, acceptingInquiries?, published? }` | `profileSlug` is 3–60 lowercase letters, digits and inner hyphens. Reserved words are `422`, a taken slug `409`. `published: true` needs a display name, and generates a slug from it if none is set. Text is moderated before saving (below). |
| `PUT /v1/vendor/profile/services` | `{ services: [{ service: 'design'\|'scanning'\|'cnc', rate?, rateUnit?: 'hour'\|'project', description? }] }` | The full set offered beyond printing (printing comes from approved capabilities). Services left out are switched off. A service an admin turned off stays off. Descriptions are moderated. |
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
| `PATCH /v1/admin/vendors/:uuid/services/:service` | `{ active, reason? }` | profile payload | `404`, `422` not offered |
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

* The current version is `VENDOR_AGREEMENT_VERSION` (config). The agreement text itself lives on the frontend, keyed by version.
* Bumping the version marks every vendor's `agreement` item incomplete. **Active vendors stay active**, but `acceptOrder` refuses them until they re-accept the new version. Their accepted orders are unaffected.

## Tax documents

* PDF only, at most 10 MB, stored on the private `s3` disk at `${S3_FILE_STORAGE_KEY}/vendors/${vendorUuid}/tax/${documentUuid}.pdf`.
* Admins download through a short-lived (5-minute) signed S3 link (`GET …/tax/document`). The storage key never appears in API payloads, and the vendor-facing API has no download endpoint.
* Stripe Express collects tax information itself. The upload is still required for every vendor, so MakeXYZ has one consistent record regardless of payout rail.

## What the gates check

| Gate | Where | Rule |
|---|---|---|
| Quote fulfillable / order routable | `order_routing_service.ts` `hasAnyCapableVendor` | Some **active** vendor has an **approved** capability for every required technology |
| Preferred routing window | `hasFullyPreferredVendor` | Same, plus `is_preferred` |
| Can this vendor accept this order | `vendorCanAcceptOrder` + `acceptOrder` | Vendor is **active**, on the **current agreement version**, capabilities **approved** (and preferred during the preferred window), payout method ready, and a payout rate for every item's material |
| Project access beyond the owner | `project_grant_service.ts` `canReachAnyProject` / `canReachProject` (`isVendor`) | Admins always. Vendors only in the **vendor role** and when **active or suspended**, never on their own customer account's projects, and for a manual project only its own vendor. |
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
| `ACCOUNT_INVITE_URL` | Frontend page that handles invitation links. The admin invite response returns `${ACCOUNT_INVITE_URL}?link=…`. |
| `VENDOR_AGREEMENT_VERSION` | Current vendor agreement version (e.g. `2026-09-01`). Bump it to require every vendor to re-accept. |
| `GOOGLE_GEOCODING_API_KEY` | Locates vendors at city level (Geocoding API and Places API (New)). Unset, vendors stay `geocodeStatus: 'pending'`. |
| `IMAGE_MODERATION` | `rekognition` checks profile images; `disabled` (local) sends every image to a person. |
| `PUBLIC_ASSET_BASE_URL` | The public host for approved images under `${S3_FILE_STORAGE_KEY}/public/`. Unset, image URLs are short-lived presigned links. |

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

# Emails to send once mail is set up

Mail isn't configured yet. Each email below is marked with `// TODO(mail):` at the service-level transition that triggers it (`grep -rn "TODO(mail)" app`).

| Trigger | Email |
|---|---|
| Invitation created / resent | The invite link to the invitee. Until mail exists, the admin API response returns the link to share by hand. Drop it from the response once the email is sent. |
| Invitation accepted | Welcome email (for vendors: the onboarding steps). Optionally notify the inviting admin. |
| Submitted for review | Notify admins that a vendor is ready for review |
| Capability rejected / tax document rejected | Tell the vendor what to fix, including the rejection reason |
| Activated | "You're live" email to the vendor |
| Suspended / reinstated | Tell the vendor, including the suspension reason |
| `VENDOR_AGREEMENT_VERSION` bumped | Ask active vendors to re-accept |
| Payout method error | Tell the vendor to reconnect their payout account |

---

# Changing the flow

| Concern | Owned by |
|---|---|
| Invitation links, accept, existing-email rules | `app/services/invitation_service.ts` |
| Checklists, status transitions, capability/tax review | `app/services/vendor_onboarding_service.ts` |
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

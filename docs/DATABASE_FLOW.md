# makexyz Database Flow

## Overview

makexyz is a manufacturing marketplace that connects customers with vendors capable of fulfilling manufacturing projects. The system is designed around the following lifecycle:

```text
Project
↓
Quote
↓
Checkout Session
↓
Payment Authorization
↓
Order (Open)
↓
Vendor Acceptance
↓
Payment Capture
↓
Production
↓
Shipping
↓
Delivery
↓
Vendor Payout
```

The database is organized to support each stage of this lifecycle while maintaining historical records, auditability, and integrations with payment processors and accounting systems.

---

# Core Concepts

## Users

The `users` table stores authentication for all system users. It has no role column: **what a user is comes from the records they hold** (`app/services/identity_service.ts`):

* a **customer** if they have a `customers` row that isn't archived (created when signup is confirmed, or lazily on first customer action);
* a **vendor** if they have a `vendors` row;
* an **admin** if they have an `admins` row with `revoked_at` null. The first admins are seeded; every later one comes through an admin invitation (`invitations.invited_by_id` records who granted it).

One user can be both a customer and a vendor. A session acts in **one role at a time** (`customer` or `vendor`, stored in the session and switched explicitly), so every request is unambiguous; admin is a record, not a switchable role.

**Same-party rule.** A user never deals with themselves: no order is ever assigned to (or paid out to) a vendor whose user is the order's customer, and the same goes for manual quotes, ratings and inquiries (`isSameParty`). A guest customer counts as the same party when its email matches the vendor user's email. The only two places `orders.vendor_id` is set (instant-quote acceptance and manual-quote payment) both check it, and any future assignment path must too.

**Suspension** is account-wide: `users.suspended_at` / `suspension_reason` block new buying in the customer role, and the user's vendor record is suspended with it (`account_suspension_service.ts`).

**Signup is verified before the account exists.** `users.email` is unique, so an account created on an unchecked address would let anyone lock the real owner out of their own email. Customer signup therefore only stores a `pending_signups` row (details plus an already-hashed password, and the project whose grant the request carried) and emails a signed link (`${ACCOUNT_SIGNUP_CONFIRM_URL}?link=<signed API path>`, 24 hours). The user, their `customers` row and a verified email are created when the link is opened, and that browser is signed in. Pending signups never reserve the address: several may name one email and the first confirmed wins (confirming deletes the rest). The signup response is the same whether or not the email is registered; an address that already has an active account is emailed "you already have an account" instead of a link. See `app/services/signup_service.ts`.

**Deleting an account archives it** (`account_archive_service.ts`). Orders, payments and ratings point at these rows, so they are kept: `customers.archived_at` hides the customer side (identity treats the user as having no customer record), and `users.archived_at` is set too when that was all the user had - a vendor or admin keeps their login. An archived user can't sign in, their tokens are deleted, and a session still holding them is dropped on its next request. Deletion is refused while any of the customer's orders is still open (not `delivered`, `refunded` or `cancelled`). Signing up again with the same email reactivates the archived rows once the link is confirmed - only the mailbox owner can bring the history back - and a vendor gets their customer side back by linking guest orders.

Additional profile information is stored in the role-specific tables (`customers`, `vendors`), which allows role-specific integrations and metadata while keeping authentication centralized.

`users.email_verified_at` records that the account holder proved they own their email: by confirming signup, accepting an emailed invitation or confirming an emailed guest-claim link, each of which counts as proof on its own. Accounts from before verify-first signup may still be unverified; they can request a verification link (resendable). A verified email is required before a customer can message vendors (see Messaging). See `app/services/email_verification_service.ts`.

A `customers` row does not require a user. Instant-quote visitors never need an account: the moment they give an email (alongside the shipping address on quote configuration, or via "email this quote to me") a **guest customer** is created with `customers.email` set and `user_id` null, and one guest row is shared by every project the same email is given for. This is what lets an abandoned quote be followed up by email. Guest customers also record an explicit marketing opt-in (`marketing_opt_in`, default false, with `marketing_opt_in_updated_at` as evidence of when the choice last changed); follow-up campaigns only go to customers who opted in. An account's consent is never changed through these public, unverified guest endpoints.

### Guest customers and account claiming

When a guest later creates an account, their guest work has to follow them. Matching by email alone is unsafe, so linking always needs proof:

* **Same browser (grant):** a signup request carrying a project grant (`x-project-grant`) attaches *that one project* to the new account's customer once signup is confirmed, along with its orders, checkout sessions and quote shipping addresses. The grant proves nothing about the guest's other projects, so nothing else moves.
* **Confirmed signup:** confirming signup proves the mailbox, so a guest customer with the same email is merged into the new account right then: every project, order, address and checkout session moves to the account's customer, the more recent marketing choice is kept, and the guest row is deleted.
* **Verified email (signed link):** guest work placed under the email *after* the account exists (quoting while signed out), or under a vendor's email, is linked by a signed link emailed to that address on request (`${ACCOUNT_CLAIM_URL}?link=<signed API path>`, 24 hours). Opening it **while signed in to that account** merges the guest the same way (so the link works once).

Neither path ever takes work from a customer that already has an account. See `app/services/customer_claim_service.ts` and `app/services/guest_claim_service.ts`.

---

## Addresses

The `addresses` table stores addresses for both customers and vendors.

Addresses may be used for:

* Customer shipping addresses
* Vendor business addresses
* Vendor shipping origin addresses

The `owner_type` field identifies whether the address belongs to a customer or vendor. An owner may have many addresses (e.g. a "Personal" and a "Business" one, distinguished by `label`), with at most one marked `is_default` at a time. A quote's shipping address is either selected from the customer's existing addresses or created new during quote configuration (see Quotes below) — a guest must give an email alongside a new shipping address, which attaches a guest customer (no user account) to the project first, so the address is owned from the start. Only a quote staff configure on a guest's behalf can create an unowned address (`customer_id: null`), which is backfilled once checkout resolves a customer.

Once an order references an address, its location fields (recipient, lines, city, state, postal code, country) are frozen — the order's tax was calculated on it and its shipping label is bought against it. Only `label` and `is_default` remain editable; a customer who moves adds a new address instead.

---

# Project Lifecycle

## Projects

A project represents a customer's manufacturing request.

A project contains:

* Files uploaded by the customer
* Manufacturing specifications
* Metadata and configuration
* Current lifecycle status

A project may have many quotes over its lifetime.

Typical statuses:

```text
draft
↓
quoted
↓
awaiting_checkout
↓
ordered
↓
fulfilled
```

Projects may also become:

* `cancelled`
* `expired`

### Instant-quote and manual projects

`projects.source` says which flow a project came through, and it never changes:

* **`instant_quote`**: a customer (often anonymous) uploads models, the slicer measures them, and the pricing engine quotes them. Only these projects are expired and purged automatically when abandoned.
* **`manual`**: a vendor starts the project from one of their inquiry threads (`conversation_id`), for that thread's customer, and quotes it by hand (see `docs/plans/manual_quotes.md`). `vendor_id` is the vendor it's directed to. That vendor and admins are the only staff who can see it; other vendors' staff access to instant-quote projects doesn't extend to it. The instant-quote upload, slicing, option and auto-quote endpoints refuse manual projects.

One inquiry can lead to several manual projects over time (repeat work). `conversations.project_id` points at the latest, and `projects.conversation_id` keeps the history.

---

## Project Files

A project may contain multiple files.

Each file stores manufacturing-specific information including:

* Material
* Volume (cm³)
* Dimensions (millimeters)
* Surface area (mm²)
* Color
* Layer height
* Infill
* Model material grams and support material grams
* Estimated print time (seconds)
* Generated G-code

These records represent the manufacturing inputs that are later used to generate quotes and order items.

The material split, print time, and dimensions are produced by the slicer service and are what the pricing engine consumes. A file must have finished slicing before it can be priced.

An instant-quote upload's file name is checked against the prohibited-item rules. The upload is never blocked, but a name with an unambiguous term (e.g. "auto sear") sets `project_files.moderation_flag = 'prohibited_item_suspected'` and opens a `project_file` moderation case. Any quote containing that file is created as `needs_review` with `review_reason = 'prohibited_item_suspected'`, so there's no checkout. A moderator approving the case clears the flag and releases the held quotes (to `draft`, or to the unfulfillable review if that still applies); blocking it keeps them held. Ambiguous part names (frame, slide, trigger...) are only recorded.

A manual project's files are different: the vendor copies them in from the inquiry thread's scanned attachments (`project_files.message_attachment_id`). They're stored as-is (`status = 'stored'`), with no technology, material or slicing, because the vendor prices them by hand.

SLS files get a geometry-only analysis instead of a traditional slice: PrusaSlicer has no powder-bed-fusion process, so the slicer service reads volume, bounding box, and surface area directly from the mesh (`prusa-slicer --info` plus a small surface-area calculation) rather than generating toolpaths. There's no G-code, no support/model material split (the surrounding powder bed is the support, reclaimed after the build), and `printTimeEstimatedSeconds` is a geometry-based approximation rather than a physics-simulated slicer output. Like SLA, SLS files aren't priced instantly - no pricing algorithm exists for either. Their parts go through review instead (see "Parts that need review" under Quotes). `GET /v1/materials` marks each technology with `instantPricing`: true when it has an active `pricing_configs` row (only FDM today), read from the database rather than a list in code.

`GET /v1/projects/:projectUuid/files` lists every part on a project, with the same access as the quote routes. The quote page uses it to rebuild itself on any device, including from an emailed quote link.

**3D previews.** The quote page draws each part from an STL:
- **STL uploads:** the original file is the preview.
- **Other formats (STEP, OBJ, IGES...):** the slicer converts every upload to STL anyway. On the first slice after upload, it saves that STL (before any orientation) beside the original as `{name}_preview.stl`, and reports the key as `project_files.preview_storage_key`.
- **Saved once per upload:** the slicing job carries `needsPreview`, which is true only when the file has no preview key and isn't an STL (`sqs_service.ts`). A technology change re-slices with `needsPreview: false`, so nothing new is written. The key survives the change, because the mesh is the same.
- **Cleanup:** the preview is deleted with the file's other storage (removing a part, project purge).
- **Serving:** `GET /v1/projects/files/:uuid/preview` returns a 10-minute signed S3 link, with the same access as `GET files/:uuid`. The browser asks for a fresh link each time it downloads, so an expired link never breaks a preview.
- **`hasPreview`:** on the file says whether there's anything to link to yet.
- **CORS:** the S3 bucket needs a rule allowing `GET` from the website's origins.

---

# Quotes

A quote represents a pricing proposal for a project.

A project may have multiple quote revisions.

Quotes contain:

* Subtotal
* Tax
* Total
* Notes
* Revision number
* Generator information
* A shipping address (`address_id`, referencing the `addresses` book — see
  Addresses above) — required before a quote can be accepted, since sales
  tax depends on the full address, not just destination country

Quotes may be:

* `draft`
* `sent`
* `accepted`
* `rejected`

Quotes are immutable pricing snapshots and should be preserved for historical reference.

Quantity lives only on quote items. Until a quote is accepted, the customer can
change line quantities (`PATCH /v1/projects/:projectUuid/quotes/:uuid/quantities`).
Each change writes a new revision in the same lineage: changed lines are repriced,
other lines carry over unchanged, and a quote that was already configured has its
tax recomputed. Automatic requotes (a material change, a newly sliced part) keep
the quantities from the latest revision, and a part quoted for the first time
starts at one.

### Parts that need review

A part the pricing engine can't price gets no line when the project is auto-quoted: one on a technology with no calculator (SLA, SLS), or with no active pricing configuration (FDM with its config deactivated). This is the fallback whenever pricing a line fails, so `instantPricing` being true is not a promise. The quote is still written, even with no lines at all. A measured part with no line on the latest live revision is **unpriced**.
* `PATCH .../accept` returns 409 (`code: 'unpriced_parts'`) while any part is unpriced, so a partial quote can't be checked out. The customer removes the part, switches it to FDM, or submits the quote for review.
* `POST /v1/projects/:projectUuid/quotes/:uuid/submit-review` takes a quantity for each unpriced part (exactly those parts), an optional note, and an email if the project has none.
  * It moves the latest draft revision to `needs_review` with `review_reason = 'manual_pricing_required'`.
  * It stores the request in `quotes.review_request` (`{ submittedAt, quantities: { [projectFileUuid]: n }, note }`).
  * While any submitted part is still unpriced, a requote keeps the review pending and carries the request forward.
* Staff see these quotes in `GET /v1/admin/quotes/needs-review`, with each part's measurements. `POST /v1/admin/quotes/:uuid/price` takes a unit price per submitted part.
  * It writes a new `draft` revision with the existing lines plus a hand-priced line per part. Their `pricing_snapshot` is `{ manual: true, technology, materialId, unitPrice, pricedById, pricedAt }`; customers only see `{ manual: true }`.
  * Shipping, lead time and tax are recomputed if the quote was configured.
  * The reviewed revision is retired as `rejected` / `superseded`.
  * The customer is emailed that the quote is ready.
* A hand-priced line keeps its unit price while the part's technology and material stay the same: a quantity change multiplies it, and requotes carry it over. Changing either sends the part back to unpriced.

### Quote emails

`POST /v1/projects/:projectUuid/email` records the guest's email (see Users) and emails them the quote. "Your quote is ready" is sent after staff pricing.
* Both emails link to `${INSTANT_QUOTE_URL}/<project uuid>?access=<project grant>`, which opens the quote on any device for 30 days without an account.
* Each project gets at most 5 emails a day.

### Manual quotes

A manual project's quotes are written by its vendor (`quotes.vendor_id`), not priced by the engine (see `docs/plans/manual_quotes.md`, section 4):

* Lines are freeform: `quote_items.line_kind` is `part`, `service` or `shipping`, each with a description, quantity and unit price, and optionally a project file and a material. `subtotal` is the part and service lines, `shipping_fee_amount` the shipping line, and `total` their sum plus tax.
* A draft is the vendor's own and never shown to the customer. The project has one lineage; each new draft after a send is the next revision, with `origin_quote_id` set to the root.
* Sending sets `sent_at`, `expires_at` (the vendor's choice, at most 90 days), the `commission_rate` snapshot, and `quoted_destination_country` / `quoted_destination_postal_code`, which the customer's address must match later. The previous sent revision becomes `rejected` with `rejection_reason = 'superseded'` and `superseded_by_quote_id`, so only one is ever `sent`. A quote whose text a moderator must check waits as `needs_review` (`review_reason = 'moderation'`).
* A sent quote past `expires_at` becomes `rejected` / `abandoned`.
* The customer sees only sent, accepted and rejected quotes. Configuring a sent quote sets its `address_id` and `tax` **in place**: the vendor's price lines don't change, and a new revision would race the vendor's own. The address must be in `quoted_destination_country`, and in `quoted_destination_postal_code` when the vendor gave one; otherwise the vendor re-quotes. Tax is computed on the vendor's lines, shipping lines with Stripe's shipping tax code. `shipping_method` and `production_time_*` stay null.
* The customer can decline a sent quote (`rejected` / `declined`); the project goes back to `draft`, so the vendor can send another revision.

---

## Quote Items

Quote items represent the individual line items that make up a quote.

Examples:

* Printing costs
* Setup charges
* Post-processing services
* Additional manufacturing services

Quote items are associated with project files and contain:

* Quantity
* Unit price
* Total
* The pricing configuration used
* A pricing snapshot

`line_kind` (`part`, `service`, `shipping`) is always `part` for instant quotes. On manual quotes, `shipping` lines carry no commission. Order items copy it, so a payout can be computed from the order alone.

Unit price is a rounded, display-oriented figure. Because it is rounded before
being multiplied out, `unit price × quantity` does not always equal `total` — the
authoritative figures are `total` and the pricing snapshot.

---

## Pricing Configuration

Manufacturing prices are calculated from constants held in the database rather
than in application code, so they can be tuned without a deploy.

`pricing_configs` is the technology-scoped, versioned header: technology,
version, active flag, and who activated it when. The constants themselves live
in a per-technology values table — currently `fdm_pricing_config_values` — so
adding a technology means adding a table rather than widening a shared one with
columns that are null for everything else.

Exactly one configuration is active per technology. Changing prices means
creating a new version and activating it, never editing an active row: each
quote item records the configuration that produced it plus a full snapshot of
the calculation, so a historical quote can still be explained months later after
the constants have moved on.

The FDM engine prices manufacturing only — model material, support material,
machine time, a failure buffer, a fixed per-line charge, a quantity discount
that decays toward a material-cost floor, and an oversize surcharge. Shipping,
tax, fees and any minimum order value are deliberately excluded; those belong to
checkout.

---

## Fees

Fees represent reusable platform charges.

Examples:

* Rush processing fee
* Handling fee
* Service fee

Fees are defined in:

* `fees`

Applied fees are stored separately:

* `quote_fees`
* `order_fees`

This preserves historical pricing even if fee definitions change in the future.

---

# Checkout Sessions

A checkout session represents a customer's intent to purchase a quote.

A checkout session is essentially a cart-like snapshot that locks pricing and customer information at the time checkout begins.

Checkout sessions exist independently of orders because an order cannot exist until the customer initiates the purchasing process.

A checkout session belongs to:

* one quote
* one project
* one customer

Statuses:

* `active`
* `expired`
* `completed`
* `failed`

### Manual quotes at checkout

A manufacturer's custom quote (`quotes.vendor_id` set) is paid while it's `sent`: **paying is the acceptance**. Before any card is touched, checkout requires that:
* the payer is the project's own customer;
* the quote is unexpired and configured (address and tax);
* the vendor can still take orders (active, on the current agreement - or an earlier one before the current version's effective date - with a ready payout method).

When the hold is authorized, one transaction:
* marks the quote `accepted`;
* creates the order already `accepted`, with `vendor_id` set to the quote's vendor and no routing stage (there's no open pool);
* writes the status history and the vendor payout;
* marks the project `ordered`.

The payment is then captured straight away. A capture that fails leaves the order accepted with the payment still authorized, and an hourly job (`CaptureManualOrders`) retries it.

If the vendor superseded the quote, or it expired, while the customer was paying (e.g. during 3D Secure), the hold is released and nothing is charged.

The inquiry thread gets the order (`conversations.order_id`), so it stays open while the order is live.

---

# Payments

Payments belong to checkout sessions.

This is intentional because payment authorization occurs before vendor acceptance.

Payment lifecycle:

```text
Checkout Session
↓
Payment Authorized
↓
Order Created
↓
Vendor Accepts
↓
Payment Captured
```

Payment statuses:

* `pending`
* `authorized`
* `captured`
* `failed`
* `refunded`
* `cancelled`

A payment is only ever `pending` while a card awaits 3D Secure: the provider returned "requires action", so no hold exists yet and no order has been created. The customer completes the bank's challenge in the browser (Stripe.js), and the next checkout call on the same session re-reads that same provider transaction. If it's now authorized, the payment becomes `authorized` and the order is created; if the challenge failed, the payment and session become `failed`. A pending payment on a session that expires is cancelled at the provider.

Every authorization is checked against the quote before a hold counts: Stripe amounts are set by the backend and re-checked on resume, and a PayPal order must have been created for exactly this quote's total (the backend creates it; the frontend only has the customer approve it).

The payment record stores:

* Payment provider
* Provider transaction identifiers
* Fees
* Gross amount
* Net amount
* Lifecycle timestamps

---

## Refunds

Refunds are children of payments.

A payment may have multiple refunds.

Refund records preserve:

* Amount
* Reason
* Timestamps

Refund rows are only ever written by the payment provider's webhook (`refund_service.ts#recordRefund`), whether the refund came from the provider's dashboard or from the app. The app issues refunds through the provider (`issueRefund`) when a vendor cancels a manual order before shipping (always a full refund), or when an admin refunds an order (`POST /v1/admin/orders/:uuid/refund`, full or partial):
* Each issue is recorded as a `refund_issued` audit event on the payment.
* The amount can't exceed what's still refundable: the payment, less the larger of what was issued and what was recorded.
* The idempotency key is derived from the payment and how many refunds came before, so a retry or double-click never refunds twice.

---

# Orders

An order represents a commercial agreement that may be fulfilled by a vendor.

Orders are created from quotes.

An order contains:

* Customer information
* Shipping address (`address_id`, copied forward from the quote at checkout)
* Pricing snapshot
* Vendor assignment
* Status information
* External references

An order initially enters the system without vendor acceptance.

Typical flow:

```text
pending
↓
paid
↓
open
↓
accepted
↓
in_progress
↓
ready_to_ship
↓
shipped
↓
delivered
```

Orders may also become:

* `rejected`
* `refunded`
* `cancelled`

---

## Vendor Onboarding

Vendors join by admin invitation (`invitations`). Accepting creates the vendor's user and `vendors` row together, and the vendor then completes an onboarding checklist before an admin reviews and activates them (`vendors.status`: `onboarding → pending_review → active`, with `suspended` reversible). Capabilities are requested by the vendor and approved by an admin (`vendor_technology_capabilities.status`). Tax forms are kept in `vendor_tax_documents`.

**Only active vendors with approved capabilities count** for quote fulfillability, order routing, order acceptance, and staff project access.

The full process (states, checklists, endpoints, frontend routing, edge cases) is documented in [VENDOR_ONBOARDING.md](./VENDOR_ONBOARDING.md).

---

## Vendor Acceptance

After an order is created, it enters the open order pool.

Open orders are visible to active vendors with approved capabilities for every technology the order needs (see Vendor Onboarding), except to the vendor whose own customer account placed the order (see Users, same-party rule).

An eligible vendor may accept an order.

Upon acceptance:

1. The order is assigned to the vendor.
2. The payment authorization is captured.
3. Production begins.

---

## Order Numbers

Every order gets a number like `ORD-7K2M9QX4AB` (`generateOrderNumber()` in `order_number_service.ts`). It's unique, enforced by a unique index on `orders.order_number`, because it's the customer's order page address: `/order/ORD-…` on the site, served by `GET /v1/orders/:orderNumber`. That endpoint matches the number whatever its case, and has the same access check as `GET /v1/projects/:projectUuid/order`: the project's grant, the owning customer, or staff. An unknown number and someone else's order both get a 404. Uuids stay the internal identifier everywhere else (vendor routes, rating links).

---

## Order Items

Order items are immutable snapshots of quote items.

They preserve:

* Descriptions
* Quantities
* Pricing

This prevents historical order information from changing if quote data is modified later.

---

# Vendor Compensation

## Vendor Payout Rates

Vendor payout rates define how revenue is split for manufacturing work.

Rates are configured per vendor and material (unique per pair), as the percentage of an order item's total paid to the vendor. They are managed by admins (`PUT /v1/admin/vendors/:uuid/payout-rates`).

**A vendor cannot accept an order unless they have a rate for every item's material** — acceptance is refused and the order stays open for another vendor. The vendor's open-order listing shows the estimated payout for each order, or why they can't accept it.

Rate changes only affect orders accepted afterwards; accepted orders keep their snapshot (below).

---

## Vendor Payouts

Vendor payouts represent money owed to vendors after work is completed. There is at most one payout per order (`order_id` is unique).

**Amount.** Snapshotted into `breakdown` (JSON) when the vendor accepts the order, in the same transaction as the `open → accepted` transition — the terms the vendor accepted under:

* Each order item's total × the vendor's rate for that item's material, rounded per line in integer cents
* Plus 100% of the order's production-time fee
* Never shipping (MakeXYZ pays for labels) or tax

If staff change a part's material on an accepted order (via the lock override), the pending payout is recalculated; a material with no rate refuses the change.

**Manual orders** are paid differently, because the vendor priced the work and ships it themselves:
* each part or service line, less the platform commission snapshotted on the quote when it was sent (`quotes.commission_rate`), rounded per line in integer cents;
* plus 100% of each shipping line;
* no per-material rates and no production-time fee.

The breakdown records each line's `lineKind` and the `commissionRate`, and is created when the customer pays (the acceptance).

**Rails.** Vendors choose how they're paid, and must have a ready payout method before they can accept orders:

* **Stripe Connect (Express)** — the server creates the connected account and stores its id in `vendors.stripe_account_id`; readiness is Stripe's `payouts_enabled`. Paid by transfer (in USD) from the platform balance. The account is created in the country of the vendor's default business address (`vendors.stripe_account_country`): non-US vendors get a cross-border payouts account where Stripe supports their country (`config/payouts.ts`), PayPal otherwise. A vendor whose business moves country is flagged (`payout_method_error`) until they reconnect, which creates a new account.
* **Legacy accounts** — existing vendors' Stripe accounts from the legacy app (same Stripe platform) are imported once into `legacy_payout_accounts`, keyed by email and confirmed with Stripe, and copied onto the vendor when that email accepts its vendor invitation. A legacy PayPal email is only a hint: the vendor still connects through Log in with PayPal. See `docs/VENDOR_ONBOARDING.md` › Legacy payout accounts.
* **PayPal** — the vendor connects through Log in with PayPal, and the verified PayPal account id (`vendors.paypal_payer_id`) is stored. Payouts go to that id, never to a typed email, because PayPal cannot verify an email belongs to a live account.

Account ids are only ever obtained from the provider, never entered by the vendor.

**Timing.** Delivery sets `eligible_at` = `orders.delivered_at` + the vendor's hold period (`vendors.payout_hold_days`, default 10 days). An hourly job sends due payouts.

Statuses:

* `pending` — waiting for delivery and the hold period
* `held` — needs review, never sent automatically (`hold_reason`: `partial_refund`, `open_dispute`, `payout_method_invalid`, `manual`)
* `processing` — sent; PayPal payouts stay here until PayPal's webhook reports the result
* `paid`
* `failed` — `failure_kind` is `recipient` (the vendor's account) or `platform` (ours)
* `cancelled`

Rules applied when a payout comes due:

* The order was fully refunded or cancelled → `cancelled` (also applied to pending/held payouts before delivery).
* Any refund on the order's payment, or an open dispute → `held` for admin review. An admin releases it (optionally at a reduced amount, recorded as an adjustment in `breakdown`) or cancels it. Refunds and disputes reviewed at release don't hold it again.
* A **recipient** failure (closed/limited account, unclaimed PayPal payout) flags the vendor (`vendors.payout_method_error`): new acceptances are blocked and their other due payouts are held. Unclaimed PayPal payouts are cancelled immediately so the funds return. Once the vendor reconnects, everything failed or held for that reason is re-queued automatically.
* A **platform** failure waits for an admin retry.

Every send uses a per-attempt idempotency key (the payout uuid, suffixed by `send_attempt` after a failed attempt is re-queued), so an interrupted send is recovered without paying twice. Every payout state change is recorded as an audit event.

Vendor payouts are separate from payments because customer payments and vendor disbursements are independent financial events.

**Not yet handled:** a refund or dispute that arrives *after* a payout was paid is not clawed back automatically — it is only visible through the refund/dispute records.

---

# Shipping

Shipping is modeled separately from orders.

An order may create one or more shipments.

Shipments store:

* Carrier
* Service level
* Tracking information (tracking number, public tracking URL, raw carrier `tracker_status`)
* Destination address (the order's `address_id`)
* Parcel weight and dimensions, as packed by the vendor
* The provider's shipment id (`easypost_shipment_id`)
* Shipping lifecycle timestamps

Statuses:

* `pending`
* `label_created`
* `shipped`
* `in_transit`
* `delivered`
* `cancelled`

## Instant-Quote Shipping (EasyPost)

Orders from instant-quote projects (`projects.source = 'instant_quote'`) ship on **MakeXYZ's own EasyPost account**. Orders from manual projects are not eligible for those labels. Their vendors ship with their own carrier and enter the tracking number (`POST /v1/vendor/orders/:uuid/tracking`, from `ready_to_ship`). That creates a `shipments` row with `source = 'vendor_tracking'`, already `shipped`, and a standalone EasyPost Tracker (`easypost_tracker_id`), and moves the order to `shipped`. The tracker's webhooks then deliver the order through the same path as a bought label. Parcel dimensions are optional for these rows.

* **Origin and return address are always MakeXYZ's** (configured via `MAKEXYZ_SHIP_FROM_*` env vars), never the vendor's own address.
* **The vendor never picks a carrier service.** The customer already paid for one at checkout (`orders.shipping_method`), so the cheapest carrier rate that satisfies it is bought automatically: `ups_2day` → UPS 2nd Day Air, `ups_overnight` → UPS Next Day Air, `free` → cheapest USPS, `international_expedited` → cheapest of an allowlist of expedited international services.
* The vendor supplies only the packed parcel (weight in ounces, dimensions in inches) and, for international destinations, customs line items.
* A label can only be bought once the order is `ready_to_ship`, and an order has at most one live (non-`cancelled`) shipment at a time.

Label purchase is split into *create* then *buy* at EasyPost, with the EasyPost shipment id persisted in between (on a `pending` shipment row). If a buy succeeds at EasyPost but fails on our side, the next attempt recovers the already-bought label instead of buying a second one. A short lease on the pending row (`label_purchase_started_at`) stops two concurrent requests from buying twice.

An unscanned label (`label_created`) can be voided by the vendor: EasyPost is asked for a refund, the label records `voided_at` and `refund_status`, and the shipment becomes `cancelled` — after which a new label can be bought.

**Buying a label does not move the order.** It stays `ready_to_ship` until the carrier reports otherwise, via EasyPost tracker webhooks:

* First in-transit scan (`in_transit`, `out_for_delivery`, `available_for_pickup`) → shipment `in_transit`, order `ready_to_ship → shipped` (sets `orders.shipped_at`).
* `delivered` → shipment `delivered`, order `shipped → delivered` (sets `orders.delivered_at`) once every live shipment for the order is delivered. A `delivered` event that skipped the in-transit scans still moves the order through `shipped` first, so both status history rows always exist.

Tracker events are applied forward-only (EasyPost doesn't guarantee ordering), and never fail on a state mismatch: an order that has since moved elsewhere (e.g. `refunded`) is left alone while the shipment still records what the carrier reported.

## Delivery → Payout Trigger

Order delivery starts the vendor payout clock: the delivery transition sets the order's payout `eligible_at` (delivered_at + the vendor's hold period) in the same transaction as `orders.delivered_at` and the `shipped → delivered` status history row. The only source of delivery is an EasyPost `delivered` tracker event.

* A later full refund moves an order to `refunded` from any status, including `delivered`; the payout job checks the order's current status and cancels the payout if it hasn't been sent. A vendor cancelling a manual order before shipping cancels its payout at once.
* A tracker that never reports `delivered` (lost package, carrier gap) leaves the order `shipped` and its payout `pending` without an `eligible_at`; `shipments.tracker_status` records the last carrier status so such cases can be found.
* Vendor-entered tracking that's still unconfirmed 21 days after shipping opens an `unconfirmed_delivery` moderation case (daily `FlagUnconfirmedDeliveries`). An admin either confirms delivery (`POST /v1/admin/orders/:uuid/mark-delivered`), which is the delivery transition above (`changed_by_id` = the admin), or refunds. A manual order's payout therefore needs carrier-confirmed delivery or an admin's decision.
* The tracker webhook matches a shipment by tracker id first, then by EasyPost shipment id, then by tracking code.
* Label cost (`shipping_labels.cost`) is MakeXYZ's cost and is not deducted from vendor payouts.

---

## Shipping Labels

Shipping labels are external artifacts generated by shipping providers.

Labels store:

* Provider information (`easypost`, the purchased rate id)
* Label URLs
* PDFs
* Label cost
* Void/refund state (`voided_at`, `refund_status`)

Separating labels from shipments allows shipping providers and labels to be regenerated or replaced without altering shipment records.

Label URLs and label cost are vendor/MakeXYZ-facing only — customers see tracking information, never the label itself.

---

# Ratings

Once an order is `delivered`, its customer can rate its vendor (`vendor_ratings`): one rating per order, within 60 days of delivery, editable for 14 days. A rating is 1–5 stars plus optional text, and the text is moderated before it's shown.

* **Instant-quote orders:** the stars count toward the vendor's score, but the text is staff-only (`body_visibility = 'staff_only'`). The customer never learned who made the part, and showing the text on the vendor's profile would reveal that.
* **Manual orders:** the text is public, signed with the customer's first name and last initial.
* **Vendor reply and report:** the vendor can post one moderated reply, and can report a rating. A moderator upholding the report hides the rating (`status = 'hidden'`).
* **Aggregate:** `vendors.rating_count` and `rating_average` are recomputed in the same transaction as any rating insert, edit or hide, and directory search ranks on them.
* **Requests:** `orders.rating_request_count` and `rating_last_requested_at` drive the rating-request emails, 3, 7 and 14 days after delivery. Guests get a signed link that takes stars only.
* **Legacy ratings:** imported ratings have `source = 'legacy'`, no order or customer, a `legacy_reference` and the original `rated_at`.

The vendor can also rate the customer privately (`customer_ratings`): once per delivered order, visible to staff and that vendor only. Low ratings from several vendors open a moderation case.

---

# History and Auditing

## Order Status Histories

Every order status transition should be recorded.

Examples:

```text
open → accepted
accepted → in_progress
in_progress → shipped
shipped → delivered
```

These records provide:

* Operational history
* Customer support visibility
* Debugging information
* Reporting capabilities

---

## Audit Events

Audit events provide a generalized audit trail across the platform.

Auditable entities include:

* Projects
* Quotes
* Orders
* Payments
* Refunds
* Vendor payouts

Each audit event stores:

* Entity type
* Entity identifier
* Event type
* Payload
* User responsible for the change

The audit system exists to provide accountability, debugging, and historical reconstruction of important business events.

---

# Messaging

Customers and vendors talk in `conversations`. The full design, including the moderation pipeline and what is still to come, is in [plans/messaging_moderation.md](./plans/messaging_moderation.md).

**Every conversation exists because of something else.** There are no free-form DMs, and vendors can never start a conversation:

* `inquiry`: a customer account with a verified email writes to an active vendor. There's one open inquiry per (customer, vendor), and new ones are capped per day (5 for accounts under 7 days old, 20 otherwise). The vendor only sees an inquiry once its first message has been delivered. The vendor can decline it, or block the customer from sending more (which also opens a moderation case).
* `order`: opened automatically when a vendor accepts an instant-quote order (`order_acceptance_service`, after payment capture). The customer sees the vendor only as "Your manufacturer" (white-label). A reassigned order cuts the previous vendor off.
* `support`: a user and MakeXYZ staff (not yet exposed).

`conversation_participants` holds who is in a thread and how they're shown (never an email address). Customers are shown to vendors as "First L.". A guest customer (no account) appears as a participant, but must create or claim an account to read or reply.

**Messages are never edited, and every submission is kept.** `messages.seq` is gap-free per conversation, assigned under a row lock on the conversation (`conversations.last_seq`). Sends are idempotent by a client-generated `client_message_id`. Every message runs through moderation (`app/services/moderation/`) before anyone else can see it, and its status records the outcome:

```text
delivered | delivered_flagged   visible to the other side
held                             waiting on automated link/attachment analysis (usually seconds)
pending_review                   held for a person (queued in moderation_cases)
blocked                          only the sender sees it, with the reason
removed                          taken down after delivery; recipients see a tombstone
```

A `held` message is judged again by the same rules once its links and attachments have been checked (`AnalyzeMessage`, see `message_analysis_service.ts`). It then becomes delivered, flagged, `pending_review` or blocked. Nothing stays held: `SweepHeldMessages` gives anything held over 20 minutes a final pass, and whatever is still undecided goes to a person.

Each moderation pass is stored in `moderation_evaluations` (the extracted signals and every `rule@version` that ran), with one `moderation_rule_hits` row per rule that fired. Rules run in `off`, `shadow` or `enforce` mode, and `moderation_rule_configs` overrides a rule's code defaults. Admins change both at runtime (`/v1/admin/moderation/rules`).

At launch, only near-certain rules enforce:
* contact details (email, phone);
* crypto wallet addresses and bank details (checksum-validated);
* link safety (below);
* attachment checks (below);
* unambiguous prohibited items (firearm parts, other weapons, drug paraphernalia, counterfeits and fraud devices). These are blocked with a policy reason and open a `prohibited_item` case.

The rest (chat-app handles, payment-intent, advertising, spam, threats, harassment and more) run in shadow until live data shows they're precise enough to promote.

The prohibited-item word lists live in code as the baseline. `moderation_terms` (unique on `category` + `term`) holds admin changes on top of them. A row for a term not in the code list adds it. A row for a built-in term overrides it: changes its action, disables it, or annotates it. Rows are never deleted, only disabled.

Each term has an action and a status:
* **action:** `block`, `review` (the default for new slang) or `weight`;
* **status:** `active`, `shadow` (matches are recorded with no effect) or `disabled`.

The `context_allow` category adds harmless-context words (like "airsoft"), which lower a prohibited-item block to review. Terms are stored normalized, and messages are matched through the same deobfuscation as the rules, so admins enter the plain spelling.

Admins list terms with 30-day hit counts, preview a term against recent messages, and add or change terms at `/v1/admin/moderation/terms`. Every change is logged in `moderation_actions` (`term_added`, `term_updated`, `term_disabled`).

**Links.** Every link is normalized, so one URL written different ways shares one cache entry, and it's checked at send time without any network call:
* private or metadata IPs, credentials in the URL, and look-alike domains (`paypa1.com`, Cyrillic homographs) are blocked;
* links to programs or archives are blocked, with a reason telling the sender to attach the file instead.

Each link is recorded in `message_urls`. Links on the allow list are delivered at once.

Any other link holds the message until it has been analysed, unless `url_scans` already has a fresh verdict for it. Each URL is analysed once per cache lifetime, however many messages contain it:
* redirects are followed, for shorteners and unknown domains, by a fetcher that refuses private addresses;
* Google Web Risk checks the original and final URL;
* RDAP gives the domain's age.

Verdicts are cached for 30 days if malicious, 24 hours if safe, and 6 hours if unknown. A malicious link blocks the message. Without a reputation, or for a domain under 30 days old, the message goes to a person. A domain under 7 days old blocks outright when the sender is a vendor or a new account.

Allow, block and user-content (file hosting) lists are built in and overridable in `url_domains`, which also counts sightings per registrable domain and stores RDAP ages. Admins manage them at `/v1/admin/moderation/domains`, and each change is logged as `domain_list_updated`.

Links are never handed out raw. Clients get a token per link, and the frontend interstitial (`LINKS_URL/<token>`) calls `GET /v1/links/:token`, which re-checks the link at click time. Notification emails carry only these interstitial links.

Every 6 hours, `RescanRecentUrls` re-checks links sent in the last 30 days whose verdict has expired. Any that turned malicious are removed from every message containing them, and each opens a `url_rescan` case.

**Attachments** (`message_attachments`):
1. The browser uploads straight to S3 with a presigned PUT into `${S3_FILE_STORAGE_KEY}/quarantine/conversations/<conversation>/`. The size is signed into the URL.
2. The upload is confirmed (`POST .../attachments/:uuid/complete`).
3. `ScanAttachment` checks the file:
   * it waits for GuardDuty Malware Protection's result tag;
   * the bytes must match the extension, and executables and archives are rejected;
   * images are re-encoded, which strips metadata, and their QR codes are decoded;
   * PDFs with JavaScript, launch actions or embedded files are rejected, and their link targets are extracted.
4. A clean file is promoted to `${S3_FILE_STORAGE_KEY}/conversations/...`. Downloads are short-lived signed URLs, only for clean files in delivered messages.

Allowed types are images (png/jpg/webp), PDF and the 3D/CAD formats. Archives are not allowed.

Text found inside a file, such as a QR code or a PDF link, is moderated with the message, as are file names. A message whose files are still being checked is `held`. A rejected file blocks its message. With no scanner verdict (`ATTACHMENT_SCANNER=disabled`, or no result within 15 minutes) the file goes to a person, and approving the message releases the file.

`message_reports` records participants reporting messages they received; several reports on a message share one case. `moderation_actions` is the append-only log of every human decision (approve, block, remove, restrict/suspend) and rule change. `messaging_risk_profiles` holds a sender's messaging trust tier: `restricted` sends everything to review, and `suspended` blocks sending except in a thread with a live order, where it's treated as `restricted`. Tiers affect messaging only, never ordering or fulfilment.

**Behavior.** Tiers are computed hourly (`RecomputeRiskProfiles`) and right after a moderator's decision:
* `new`: an account under 7 days old or with fewer than 5 delivered messages;
* `trusted`: 60+ days, 50+ delivered messages, and no confirmed violations or reports in 30 days;
* `standard`: everyone else.

Two confirmed violations in 30 days restrict a sender automatically for 30 days. A violation is "confirmed" when a moderator upheld a block or removal; automatic blocks never count. A moderator's restriction or suspension (`tier_source = manual`) is left alone until it expires, and suspension is only ever manual.

A temporary hold (`hold_until`, 24 hours) sends everything to review and opens a `behavioral` case. It applies after more than 3 blocked messages in an hour, or when two vendors block the same customer within 30 days. It expires on its own.

The profile also caches counters for the send-time rules: delivered messages, plus confirmed violations, reports received and vendor blocks over 30 days. It also holds the sender's hourly baseline: a burst far above it opens a case.

At send time the rules also see:
* volume per hour and day;
* how many vendors a customer contacted this week;
* blocks in the last hour;
* near-duplicate text sent to other conversations (word-pair resemblance);
* how many other senders linked the same domain today.

Each day, `DetectBehaviorPatterns` opens cases for new accounts converging on one unlisted domain, and for vendors reported far more than their peers. `SampleAuditMessages` queues a small random sample of unflagged delivered messages, so moderators can find what the rules miss. Behavioral cases carry `details`, and `dedup_key` keeps them to one open case per pattern. Admins see profiles at `/v1/admin/moderation/profiles`.

**LLM-assisted moderation.** Only messages the rules *escalated* (ambiguous, never blocked) reach Claude, which runs on Amazon Bedrock through the default AWS credentials, in `BEDROCK_REGION`. `LLM_MODERATION_MODE` sets what happens:
* **`off`** (the default): escalations go to a person.
* **`shadow`**: a person still decides, and the verdict is recorded alongside for comparison.
* **`enforce`**: an escalation is held, and the verdict decides:
  * an allow with confidence of at least 0.85 delivers;
  * a block with confidence of at least 0.95, in contact, payment, spam or scam, blocks without a reason;
  * everything else goes to a person, including any harassment or threat, any suspected prompt injection, a refusal, an error or a malformed reply.

The model gets pseudonymized context: roles and relative times, never names, emails, phones or totals. That covers the last 10 messages (withheld ones as placeholders), the deal phase, the sender's counters, the rules that fired and the link verdicts. The content is wrapped in per-request delimiters.

Each sender is limited to 10 calls an hour. The same text from the same sender within a day reuses the earlier verdict.

Verdicts, token usage and estimated cost are stored in `moderation_evaluations.llm`. `/v1/admin/moderation/llm-stats` reports calls, cost, failures, and agreement with moderators' decisions. Run `node ace moderation:llm-eval` against the labelled set in `tests/fixtures/moderation/llm_eval.json` before enforcing.

**Moderator tooling.** A moderator claims a case while working it; the claim lapses after 30 minutes, and until then nobody else can act on the case. `GET /v1/admin/moderation/cases/:uuid` returns everything about a case in one response:
* the message, with its evidence highlighted;
* the thread around it, withheld messages included;
* the participants' real identities;
* the sender's risk profile and past cases;
* the order;
* every link and attachment with its analysis;
* every moderation pass, with the rules that fired, the score breakdown, the tier's thresholds and the LLM verdict;
* reports and the actions already taken.

Moderators can approve, block or restrict. They can also warn the subject by private email (not in the thread, which the other side would see) and close the conversation early. And they can label a case with a category, a pattern note, and whether automation missed it. Each of these is logged in `moderation_actions`.

Text a moderator blocks as spam, advertising or a scam is blocked at once for anyone who sends it again (`spam.known_blocked_text`). A daily digest emails admins when senders are waiting on held messages.

**The learning loop.** Each evaluation stores `context`: the sender role, channel, conversation, tier and behavioral lookups. That makes past messages replayable:
* `node ace moderation:replay --rule <id> --since 90d` measures a candidate rule's recall on confirmed violations and its false positives on known-clean messages.
* `/v1/admin/moderation/rules/stats` reports each rule's precision against moderators' decisions, and flags enforcing rules that keep getting overturned.

The daily audit sample also re-checks about 5% of automatic blocks.

The weekly `DiscoverAbusePatterns` job groups the week's confirmed violations by shared domain, near-duplicate text, distinctive phrases, sender cohort and rule combination, with optional LLM summaries. The results are stored in `moderation_pattern_reports` and served at `/v1/admin/moderation/pattern-reports`. The job never changes rules.

`node ace moderation:export-corpus` exports labelled messages, anonymized, as fixtures.

**Lifecycle.** An inquiry becomes `read_only` after 60 days without messages (the customer can reopen it by posting within 90 days), or when the vendor declines or blocks. An order thread stops accepting messages as soon as its order is refunded, cancelled, reassigned, or delivered more than 14 days ago. The hourly `CloseExpiredConversations` job records that as `read_only`.

**Notifications.** A delivered message schedules one debounced email per recipient, about 3 minutes later, covering everything they haven't read or been emailed about (`conversation_participants.last_notified_seq`). Message text is only included when every message in the email is delivered, unflagged and from an established sender.

---

# End-to-End Flow

```text
Customer
↓
Project
↓
Project Files
↓
Quote
↓
Quote Items + Fees
↓
Checkout Session
↓
Payment Authorization
↓
Order (Open)
↓
Vendor Acceptance
↓
Payment Capture
↓
Production
↓
Shipment
↓
Shipping Label
↓
Delivered
↓
Vendor Payout
↓
Audit and Historical Records
```

This flow separates customer intent, pricing, payment processing, fulfillment, shipping, and vendor compensation into distinct domains while maintaining historical accuracy and supporting external integrations such as Stripe, PayPal, and QuickBooks.

/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import router from '@adonisjs/core/services/router'
import transmit from '@adonisjs/transmit/services/main'
import { controllers } from '#generated/controllers'
import {
  attachmentThrottle,
  checkoutThrottle,
  emailVerificationThrottle,
  instantQuoteEditThrottle,
  quoteEmailThrottle,
  signupThrottle,
  instantQuoteResliceThrottle,
  instantQuoteThrottle,
  landingVisitThrottle,
  linkThrottle,
  messagingThrottle,
  vendorImageThrottle,
  vendorSearchThrottle,
} from '#start/limiter'

router.get('/', () => {
  return { hello: 'world' }
})

// __transmit/subscribe and __transmit/unsubscribe stay public - channel
// authorization (start/transmit.ts) does the real access check per-channel,
// the same grant/customer/admin/vendor pattern as the rest of this flow, so there's
// no additional route-level middleware to add here.
transmit.registerRoutes()

router
  .group(() => {
    router
      .group(() => {
        router.post('login', [controllers.AccessTokens, 'store'])
        // Customer signup is verified before the account exists: this only
        // emails a link (throttled per address - it sends mail), and the
        // account is created when the signed link is confirmed. See
        // signup_service.ts.
        router.post('new-customer', [controllers.NewCustomer, 'store']).use(signupThrottle)
        router
          .post('signup-confirmations/:uuid', [controllers.SignupConfirmations, 'confirm'])
          .as('signup_confirmations.confirm')

        // Admin invitations, public side - authorized by the signed URL the
        // admin shared, checked in the controller (request.hasValidSignature)
        // along with the invitation's own state. See
        // docs/VENDOR_ONBOARDING.md.
        router.get('invitations/:uuid', [controllers.Invitations, 'show'])
        router.post('invitations/:uuid/accept', [controllers.Invitations, 'accept'])
      })
      .prefix('auth')
      .as('auth')

    // Admin portal sign-in - Google Workspace only (admin_auth_controller.ts).
    // Public: the redirect starts the OAuth flow, the callback is Google's
    // redirect back (state-checked in the controller). Reached through the
    // admin portal's /api proxy, so the session belongs to its host.
    router
      .group(() => {
        router.get('google/redirect', [controllers.AdminAuth, 'redirect'])
        router.get('google/callback', [controllers.AdminAuth, 'callback'])
      })
      .prefix('admin-auth')
      .as('adminAuth')

    router
      .group(() => {
        router.get('profile', [controllers.Profile, 'show'])
        router.patch('profile', [controllers.Profile, 'update'])
        router.post('logout', [controllers.AccessTokens, 'destroy'])
        // Deleting the account (account_archive_service.ts): archives the
        // customer side, and the whole login when that's all it had.
        router.delete('/', [controllers.Account, 'destroy'])

        // Switch the session between the customer and vendor roles - a
        // session acts in one at a time (identity_service.ts).
        router.put('role', [controllers.AccountRole, 'update'])

        // Customer-role only (middleware.role - 403 wrong_role while acting
        // as a vendor).
        router
          .group(() => {
            // The signed-in customer's dashboard lists (quote-centric: no projects).
            router.get('quotes', [controllers.AccountQuotes, 'index'])
            router.get('orders', [controllers.AccountOrders, 'index'])

            // The customer's own saved-address book (personal/business/etc,
            // selectable during quote configuration - see QuotesController#configure).
            router.get('addresses', [controllers.Addresses, 'index'])
            router.post('addresses', [controllers.Addresses, 'store'])
            router.get('addresses/:uuid', [controllers.Addresses, 'show'])
            router.patch('addresses/:uuid', [controllers.Addresses, 'update'])
            router.delete('addresses/:uuid', [controllers.Addresses, 'destroy'])
          })
          .use(middleware.role({ role: 'customer' }))

        // Linking earlier guest quotes/orders placed under this account's
        // email: resend the emailed link, and confirm it (signed - checked in
        // the controller, and only for the account it was issued to). See
        // guest_claim_service.ts. Either role: confirming creates the
        // Customer row, which is how a vendor-only account gets its customer
        // side (identity_service.ts#availableRolesOf).
        router.post('guest-claims', [controllers.GuestClaims, 'store'])
        router.post('guest-claims/:customerUuid/:userUuid', [controllers.GuestClaims, 'confirm'])

        // Proving this account owns its email - required before a customer
        // can message vendors. Resend is throttled (it sends mail); confirm
        // is signed and only valid for the account it was issued to. See
        // email_verification_service.ts.
        router
          .post('email-verification', [controllers.EmailVerifications, 'store'])
          .use(emailVerificationThrottle)
        router.post('email-verification/:userUuid/:emailHash', [
          controllers.EmailVerifications,
          'confirm',
        ])
      })
      .prefix('account')
      .as('profile')
      .use(middleware.auth())

    router
      .group(() => {
        // Public instant-quote entry point: upload -> price, no account needed.
        // Throttled because every call writes to S3 and invokes the slicing
        // Lambda. Anonymous callers receive a signed grant in the response,
        // which authorizes their follow-up requests.
        //
        // The manual-project flow will live at POST ':projectUuid/files'.
        router
          .post('files', [controllers.ProjectFiles, 'storeInstantQuoteFiles'])
          .use(instantQuoteThrottle)
        // Public: instant-quote customers are anonymous and authorize with their
        // project grant. Throttled because a technology change re-enqueues a
        // slicing job, so each call costs a Lambda invocation.
        router
          .patch('files/:uuid/technology', [controllers.ProjectFiles, 'updateTechnology'])
          .use(instantQuoteResliceThrottle)
        // Public, same authorization as technology - no re-slice, so no extra
        // Lambda cost, so it takes the looser edit limit, not the re-slice one.
        router
          .patch('files/:uuid/material', [controllers.ProjectFiles, 'updateMaterial'])
          .use(instantQuoteEditThrottle)
        // Public, no pricing-lock check - color doesn't affect grams or price,
        // so it stays changeable any time before the order is placed.
        router
          .patch('files/:uuid/color', [controllers.ProjectFiles, 'updateColor'])
          .use(instantQuoteEditThrottle)
        router
          .patch('files/:uuid/slicing-result', [controllers.ProjectFiles, 'updateSlicingResult'])
          .use(middleware.slicerCallbackAuth())
        // Best-effort progress pings from the slicer, same auth as the
        // terminal slicing-result callback above.
        router
          .patch('files/:uuid/slicing-progress', [
            controllers.ProjectFiles,
            'updateSlicingProgress',
          ])
          .use(middleware.slicerCallbackAuth())
        // Public, same grant/customer/admin/vendor authorization as the other
        // project-file endpoints - lets a client recover current
        // status/progress with a plain GET after reconnecting. Not throttled:
        // unlike the mutation endpoints above, a read here costs no S3 write
        // or Lambda invocation.
        router.get('files/:uuid', [controllers.ProjectFiles, 'show'])
        // Public, same access as show: a signed link to the part's STL for the
        // quote page's 3D viewer. Throttled - each call signs a fresh link.
        router
          .get('files/:uuid/preview', [controllers.ProjectFiles, 'preview'])
          .use(instantQuoteEditThrottle)
        // Public, same access as the quote routes: every part on the project,
        // so the quote page can rebuild itself on any device (e.g. from an
        // emailed quote link). A read - not throttled.
        router.get(':projectUuid/files', [controllers.ProjectFiles, 'index'])
        // Public, same authorization as the file endpoints above: removes a part
        // from an instant quote and reprices without it (cancels the project
        // when it was the last file). Throttled like the other mutations.
        router
          .delete('files/:uuid', [controllers.ProjectFiles, 'destroy'])
          .use(instantQuoteEditThrottle)
        router.post(':projectUuid/quotes', [controllers.Quotes, 'store']).use(middleware.auth())
        // Public, same grant/customer/admin/vendor authorization as the other quote
        // endpoints - lets a customer/frontend discover every quote lineage
        // on a project (e.g. two resulting quotes after an admin split, or a
        // single 'needs_review' quote awaiting one). Not throttled: a read
        // costs no S3 write or Lambda invocation.
        router.get(':projectUuid/quotes', [controllers.Quotes, 'index'])
        // One quote by uuid - same access as the list (a manual project's
        // drafts stay hidden from its customer).
        router.get(':projectUuid/quotes/:uuid', [controllers.Quotes, 'show'])
        // The customer turns down a manufacturer's custom quote (account only;
        // the optional reason goes to the thread as a moderated message).
        router
          .patch(':projectUuid/quotes/:uuid/decline', [controllers.Quotes, 'decline'])
          .use(middleware.auth())
        // Public, same grant/customer/admin/vendor authorization as the other quote
        // endpoints - the production-time tiers, fees, and which ones this
        // quote's parts can meet, for the configure step. Not throttled: a
        // read with no external calls.
        router.get(':projectUuid/quotes/:uuid/production-time-options', [
          controllers.Quotes,
          'productionTimeOptions',
        ])
        // Public: instant-quote customers are anonymous and authorize with
        // their project grant, same as the file-mutation endpoints above.
        // Throttled since it calls out to the tax calculator.
        router
          .patch(':projectUuid/quotes/:uuid/configure', [controllers.Quotes, 'configure'])
          .use(instantQuoteEditThrottle)
        // Public, same access as configure. Throttled since it reprices lines
        // and, on a configured quote, calls out to the tax calculator.
        router
          .patch(':projectUuid/quotes/:uuid/quantities', [controllers.Quotes, 'updateQuantities'])
          .use(instantQuoteEditThrottle)
        router
          .patch(':projectUuid/quotes/:uuid/accept', [controllers.Quotes, 'accept'])
          .use(instantQuoteEditThrottle)
        // Same access: takes back accept (an editable draft revision again)
        // until payment is authorized - see checkout_service#reopenQuote.
        router
          .patch(':projectUuid/quotes/:uuid/reopen', [controllers.Quotes, 'reopen'])
          .use(instantQuoteEditThrottle)
        // Public, same access and throttle as accept: submits the parts that
        // can't be priced instantly (e.g. SLA/SLS) for staff to price.
        router
          .post(':projectUuid/quotes/:uuid/submit-review', [controllers.Quotes, 'submitReview'])
          .use(instantQuoteEditThrottle)
        // Public, same grant/customer/admin/vendor authorization as the quote
        // endpoints above. Checkout in one call: opens the checkout session
        // and authorizes payment. Throttled: it calls out to a payment
        // provider.
        router
          .post(':projectUuid/quotes/:uuid/pay', [controllers.CheckoutSessions, 'pay'])
          .use(checkoutThrottle)
        // Same access, and throttled for the same reason: creates the PayPal
        // order for the quote (server-side, so the browser never sets the
        // amount) for the frontend's PayPal Buttons to approve before pay.
        router
          .post(':projectUuid/quotes/:uuid/paypal-order', [
            controllers.CheckoutSessions,
            'paypalOrder',
          ])
          .use(checkoutThrottle)
        // Public, same grant/customer/admin/vendor authorization as the other
        // project endpoints - a receipt/status check after checkout. Not
        // throttled: a read costs no S3 write or Lambda invocation.
        router.get(':projectUuid/order', [controllers.Orders, 'show'])
        // Optional lead capture, offered after the price is shown. Public and
        // authorized by the project grant, so it is throttled too.
        router
          .post(':projectUuid/email', [controllers.Projects, 'captureEmail'])
          .use([instantQuoteEditThrottle, quoteEmailThrottle])
      })
      .prefix('projects')
      .as('projects')

    // Public: feeds the checkout/quote-configuration address form's country
    // dropdown. Not project-scoped, so it lives outside the projects group.
    router.get('serviceable-countries', [controllers.ServiceableCountries, 'index'])

    // Public: the instant-quote option pickers - every technology, its
    // materials, and each material's colors, i.e. the valid values for the
    // PATCH files/:uuid/{technology,material,color} endpoints. Not
    // project-scoped and costs no S3 write or Lambda invocation, so it is
    // neither grant-authorized nor throttled.
    router.get('materials', [controllers.Materials, 'index'])

    // Messaging between customers and vendors - see
    // docs/plans/messaging_moderation.md. Every conversation hangs off an
    // inquiry or an order; access is per participant (404 otherwise, see
    // conversation_access_service.ts). Every message is moderated before
    // anyone else sees it.
    router
      .group(() => {
        router.get('conversations', [controllers.Conversations, 'index'])
        router.get('conversations/:uuid', [controllers.Conversations, 'show'])
        router.get('conversations/:uuid/messages', [controllers.Conversations, 'messages'])
        router
          .post('conversations/:uuid/messages', [controllers.Conversations, 'storeMessage'])
          .use(messagingThrottle)
        router.post('conversations/:uuid/read', [controllers.Conversations, 'markRead'])
        router
          .post('conversations/:uuid/messages/:messageUuid/report', [
            controllers.MessageReports,
            'store',
          ])
          .use(messagingThrottle)

        // Attachments: presigned upload into quarantine, confirm, then send
        // with attachmentUuids; downloadable once scanned clean (see
        // attachment_service.ts).
        router
          .post('conversations/:uuid/attachments', [controllers.ConversationAttachments, 'store'])
          .use(attachmentThrottle)
        router.post('conversations/:uuid/attachments/:attachmentUuid/complete', [
          controllers.ConversationAttachments,
          'complete',
        ])
        router.get('conversations/:uuid/attachments/:attachmentUuid', [
          controllers.ConversationAttachments,
          'show',
        ])

        // A customer starting a conversation with a vendor (verified email
        // required - see conversation_service.ts#createInquiry). Customer role only.
        router
          .post('vendors/:vendorUuid/inquiries', [controllers.Inquiries, 'store'])
          .use([middleware.role({ role: 'customer' }), messagingThrottle])
      })
      .as('messaging')
      .use(middleware.auth())

    // Public: the link interstitial's click-time check. Message links are
    // only handed out as tokens (see LinksController), including in emails
    // to people who may not be signed in.
    router.get('links/:token', [controllers.Links, 'show']).use(linkThrottle)

    // Public vendor directory (docs/plans/manual_quotes.md, section 2).
    // Search is a POST so the searcher's location stays out of URLs, logs
    // and caches. Nothing here returns coordinates or street addresses.
    router.post('vendors/search', [controllers.Vendors, 'search']).use(vendorSearchThrottle)
    router.get('vendors/:slug', [controllers.Vendors, 'show'])
    // A listed vendor's ratings, and similar vendors (shown after an inquiry).
    router.get('vendors/:slug/ratings', [controllers.VendorRatings, 'index'])
    router.get('vendors/:slug/similar', [controllers.Vendors, 'similar'])
    // Public, same grant/customer/admin/vendor authorization as the project order
    // route: the customer's order page, addressed by its order number.
    router
      .get('orders/:orderNumber', [controllers.Orders, 'showByNumber'])
      .use(instantQuoteEditThrottle)
    // A guest's star rating from the signed link in a rating-request email -
    // authorized by the signature, checked in the controller.
    router
      .post('ratings/orders/:uuid', [controllers.VendorRatings, 'storeGuest'])
      .as('ratings.guest')
      .use(landingVisitThrottle)

    // The customer rating a delivered order (vendor_rating_service.ts).
    router
      .group(() => {
        router.get('orders/:uuid/rating', [controllers.VendorRatings, 'show'])
        router.post('orders/:uuid/rating', [controllers.VendorRatings, 'store'])
        router.patch('orders/:uuid/rating', [controllers.VendorRatings, 'update'])
      })
      .as('ratings')
      .use([middleware.auth(), middleware.role({ role: 'customer' })])
    // City pages: the indexable ones (sitemap, city index), and any one by slug.
    router.get('locations', [controllers.Locations, 'index'])
    router.get('locations/:slug', [controllers.Locations, 'show'])
    // Demand logging for city pages - the frontend records landing visits.
    router
      .post('analytics/landing-visits', [controllers.LandingVisits, 'store'])
      .use(landingVisitThrottle)

    // Public: the configure step's shipping-method picker - the methods and
    // fees offered to ?country=XX. Not project-scoped (shipping depends only
    // on the destination), and not throttled: a read with no external calls.
    router.get('shipping-options', [controllers.ShippingOptions, 'index'])

    // Vendor role only - middleware.auth() resolves the user,
    // middleware.role() requires the session to be acting as a vendor (403
    // wrong_role otherwise), and the controller resolves the Vendor record
    // (resolveVendor - no policy/ability convention exists yet in this
    // codebase, see CLAUDE.md).
    router
      .group(() => {
        router.get('orders', [controllers.VendorOrders, 'index'])
        // This vendor's own orders already accepted and still in production -
        // index above is only ever the open queue available to accept.
        router.get('orders/active', [controllers.VendorOrders, 'active'])
        router.patch('orders/:uuid/accept', [controllers.VendorOrders, 'accept'])
        router.patch('orders/:uuid/start-production', [controllers.VendorOrders, 'startProduction'])
        router.patch('orders/:uuid/ready-to-ship', [controllers.VendorOrders, 'readyToShip'])
        // Manual orders: the vendor ships with their own carrier and enters
        // the tracking number, or cancels before shipping (full refund) - see
        // manual_order_service.ts.
        router.post('orders/:uuid/tracking', [controllers.VendorOrders, 'tracking'])
        router.post('orders/:uuid/cancel', [controllers.VendorOrders, 'cancel'])
        // Ratings: the vendor's own, a reply, a report, and their private
        // rating of the customer after delivery.
        router.get('ratings', [controllers.VendorRatings, 'vendorIndex'])
        router.post('ratings/:uuid/reply', [controllers.VendorRatings, 'reply'])
        router.post('ratings/:uuid/report', [controllers.VendorRatings, 'report'])
        router.post('orders/:uuid/customer-rating', [controllers.VendorRatings, 'rateCustomer'])

        // Instant-quote shipping labels, bought on MakeXYZ's EasyPost account
        // (see shipment_service.ts).
        router.get('orders/:uuid/shipments', [controllers.VendorShipments, 'index'])
        router.post('orders/:uuid/shipments', [controllers.VendorShipments, 'store'])
        router.post('orders/:uuid/shipments/:shipmentUuid/void', [
          controllers.VendorShipments,
          'void',
        ])

        // Vendor payouts and payout setup (Stripe Connect or Log in with
        // PayPal) - see vendor_payout_method_service.ts.
        router.get('payouts', [controllers.VendorPayouts, 'index'])
        router.get('payout-method', [controllers.VendorPayoutMethods, 'show'])
        router.post('payout-method/stripe/onboarding', [
          controllers.VendorPayoutMethods,
          'startStripe',
        ])
        router.post('payout-method/paypal/connect', [
          controllers.VendorPayoutMethods,
          'startPaypal',
        ])
        router.post('payout-method/paypal/callback', [
          controllers.VendorPayoutMethods,
          'completePaypal',
        ])

        // The vendor's own saved-address book (e.g. return/pickup addresses).
        router.get('addresses', [controllers.VendorAddresses, 'index'])
        router.post('addresses', [controllers.VendorAddresses, 'store'])
        router.get('addresses/:uuid', [controllers.VendorAddresses, 'show'])
        router.patch('addresses/:uuid', [controllers.VendorAddresses, 'update'])
        router.delete('addresses/:uuid', [controllers.VendorAddresses, 'destroy'])

        // Onboarding checklist - the address and payout-method steps use the
        // endpoints above. See docs/VENDOR_ONBOARDING.md.
        router.get('onboarding', [controllers.VendorOnboarding, 'show'])
        router.patch('onboarding/profile', [controllers.VendorOnboarding, 'updateProfile'])
        router.put('onboarding/capabilities', [controllers.VendorOnboarding, 'setCapabilities'])
        router.post('onboarding/agreement', [controllers.VendorOnboarding, 'acceptAgreement'])
        router.put('onboarding/tax', [controllers.VendorOnboarding, 'uploadTax'])
        router.post('onboarding/submit', [controllers.VendorOnboarding, 'submit'])

        // The public directory profile: text, publishing, services,
        // indicative prices, photo and portfolio (moderated - see
        // vendor_profile_service.ts and vendor_image_service.ts).
        router.get('profile', [controllers.VendorProfile, 'show'])
        router.patch('profile', [controllers.VendorProfile, 'update'])
        router.put('profile/services', [controllers.VendorProfile, 'setServices'])
        router.put('profile/prices', [controllers.VendorProfile, 'setPrices'])
        router
          .post('profile/images', [controllers.VendorProfile, 'createImage'])
          .use(vendorImageThrottle)
        router.put('profile/images/order', [controllers.VendorProfile, 'reorderImages'])
        router.post('profile/images/:uuid/complete', [controllers.VendorProfile, 'completeImage'])
        router.delete('profile/images/:uuid', [controllers.VendorProfile, 'destroyImage'])

        // Manual projects (docs/plans/manual_quotes.md, section 3): started
        // from this vendor's inquiry thread, files copied in from the thread's
        // scanned attachments (manual_project_service.ts).
        router.post('inquiries/:conversationUuid/project', [
          controllers.VendorManualProjects,
          'store',
        ])
        router.get('projects', [controllers.VendorManualProjects, 'index'])
        router.get('projects/:uuid', [controllers.VendorManualProjects, 'show'])
        router.post('projects/:uuid/files', [controllers.VendorManualProjects, 'addFiles'])
        router.get('projects/:uuid/files/:fileUuid/download', [
          controllers.VendorManualProjects,
          'downloadFile',
        ])
        router.delete('projects/:uuid/files/:fileUuid', [
          controllers.VendorManualProjects,
          'destroyFile',
        ])
        // Manual quotes on those projects: drafts, revisions, sending
        // (manual_quote_service.ts).
        router.get('projects/:projectUuid/quotes', [controllers.VendorManualQuotes, 'index'])
        router.post('projects/:projectUuid/quotes', [controllers.VendorManualQuotes, 'store'])
        router.get('projects/:projectUuid/quotes/:uuid', [controllers.VendorManualQuotes, 'show'])
        router.patch('projects/:projectUuid/quotes/:uuid', [
          controllers.VendorManualQuotes,
          'update',
        ])
        router.delete('projects/:projectUuid/quotes/:uuid', [
          controllers.VendorManualQuotes,
          'destroy',
        ])
        router.post('projects/:projectUuid/quotes/:uuid/send', [
          controllers.VendorManualQuotes,
          'send',
        ])

        // Vendor-only controls over inquiries: pass on one, or block the
        // customer (also opens a moderation case).
        router.post('conversations/:uuid/decline', [controllers.VendorConversations, 'decline'])
        router.post('conversations/:uuid/block-customer', [
          controllers.VendorConversations,
          'blockCustomer',
        ])
      })
      .prefix('vendor')
      .as('vendor')
      .use([middleware.auth(), middleware.role({ role: 'vendor' })])

    // Admin-only - middleware.auth() resolves the user, middleware.admin()
    // resolves their admins record once per request, and each controller's
    // isAdmin() check (synchronous, reads that result) returns 403 for
    // anyone else - vendors included.
    router
      .group(() => {
        router.get('quotes/needs-review', [controllers.AdminQuotes, 'needsReview'])
        // Refunds through the payment provider (full or partial), and
        // confirming a delivery the carrier never reported.
        router.get('orders', [controllers.AdminOrders, 'index'])
        router.get('orders/:uuid', [controllers.AdminOrders, 'show'])
        router.post('orders/:uuid/refund', [controllers.AdminOrders, 'refund'])
        router.post('orders/:uuid/mark-delivered', [controllers.AdminOrders, 'markDelivered'])
        router.post('quotes/:uuid/split', [controllers.AdminQuotes, 'split'])
        // Staff price the parts a customer submitted for review, then the
        // customer is emailed that the quote is ready.
        router.post('quotes/:uuid/price', [controllers.AdminQuotes, 'price'])

        router.get('payouts', [controllers.AdminVendorPayouts, 'index'])
        router.post('payouts/:uuid/release', [controllers.AdminVendorPayouts, 'release'])
        router.post('payouts/:uuid/cancel', [controllers.AdminVendorPayouts, 'cancel'])
        router.post('payouts/:uuid/retry', [controllers.AdminVendorPayouts, 'retry'])
        router.get('vendors/:uuid/payout-rates', [controllers.AdminVendorPayouts, 'rates'])
        router.put('vendors/:uuid/payout-rates', [controllers.AdminVendorPayouts, 'updateRates'])
        router.patch('vendors/:uuid', [controllers.AdminVendorPayouts, 'updateVendor'])

        // Invitations and vendor review - see docs/VENDOR_ONBOARDING.md.
        router.get('invitations', [controllers.AdminInvitations, 'index'])
        router.post('invitations', [controllers.AdminInvitations, 'store'])
        router.post('invitations/:uuid/resend', [controllers.AdminInvitations, 'resend'])
        router.post('invitations/:uuid/revoke', [controllers.AdminInvitations, 'revoke'])

        router.get('vendors', [controllers.AdminVendors, 'index'])
        router.get('vendors/:uuid', [controllers.AdminVendors, 'show'])
        router.patch('vendors/:uuid/capabilities/:technology', [
          controllers.AdminVendors,
          'reviewCapability',
        ])
        router.patch('vendors/:uuid/services/:service/review', [
          controllers.AdminVendors,
          'reviewService',
        ])
        router.get('vendors/:uuid/tax/document', [controllers.AdminVendors, 'taxDocument'])
        router.post('vendors/:uuid/tax/verify', [controllers.AdminVendors, 'verifyTax'])
        router.post('vendors/:uuid/tax/reject', [controllers.AdminVendors, 'rejectTax'])
        router.post('vendors/:uuid/activate', [controllers.AdminVendors, 'activate'])
        router.post('vendors/:uuid/suspend', [controllers.AdminVendors, 'suspend'])
        router.post('vendors/:uuid/reinstate', [controllers.AdminVendors, 'reinstate'])
        // Links legacy payout details for a vendor who accepted their
        // invitation with a different email (legacy_payout_account_service.ts).
        router.post('vendors/:uuid/legacy-payout-account', [
          controllers.AdminVendors,
          'linkLegacyPayout',
        ])
        // Account-wide suspension for any user - covers both the customer and
        // vendor roles (account_suspension_service.ts).
        router.get('users', [controllers.AdminUsers, 'index'])
        router.get('users/:uuid', [controllers.AdminUsers, 'show'])
        router.post('users/:uuid/suspend', [controllers.AdminUsers, 'suspend'])
        router.post('users/:uuid/reinstate', [controllers.AdminUsers, 'reinstate'])

        // The public directory: a vendor's profile as they see it, taking it
        // out of the directory, turning off a service, vendor images.
        router.get('vendors/:uuid/profile', [controllers.AdminVendorProfiles, 'show'])
        router.post('vendors/:uuid/profile/unpublish', [
          controllers.AdminVendorProfiles,
          'unpublish',
        ])
        router.patch('vendors/:uuid/services/:service', [
          controllers.AdminVendorProfiles,
          'setService',
        ])
        router.get('vendor-images/:uuid', [controllers.AdminVendorProfiles, 'showImage'])
        // City pages from search demand: candidates (places searched with no
        // page), turned into a page or dismissed - city_page_candidate_service.ts.
        router.get('location-candidates', [controllers.AdminLocationCandidates, 'index'])
        router.post('location-candidates/:uuid/action', [
          controllers.AdminLocationCandidates,
          'action',
        ])
        router.post('location-candidates/:uuid/dismiss', [
          controllers.AdminLocationCandidates,
          'dismiss',
        ])
        router.post('vendor-images/:uuid/reject', [controllers.AdminVendorProfiles, 'rejectImage'])

        // Messaging oversight: read-only conversations (every message, with
        // the moderation rules that fired) and the review queue.
        router.get('conversations', [controllers.AdminConversations, 'index'])
        router.get('conversations/:uuid', [controllers.AdminConversations, 'show'])
        router.get('moderation/cases', [controllers.AdminModerationCases, 'index'])
        router.post('moderation/cases/:uuid/approve', [controllers.AdminModerationCases, 'approve'])
        router.post('moderation/cases/:uuid/block', [controllers.AdminModerationCases, 'block'])
        router.post('moderation/cases/:uuid/restrict', [
          controllers.AdminModerationCases,
          'restrict',
        ])
        // Step 7 tooling: the full case view, claiming, labels, warnings, closing.
        router.get('moderation/cases/:uuid', [controllers.AdminModerationCases, 'show'])
        router.post('moderation/cases/:uuid/claim', [controllers.AdminModerationCases, 'claim'])
        router.post('moderation/cases/:uuid/release', [controllers.AdminModerationCases, 'release'])
        router.patch('moderation/cases/:uuid/label', [controllers.AdminModerationCases, 'label'])
        router.post('moderation/cases/:uuid/warn', [controllers.AdminModerationCases, 'warn'])
        router.post('moderation/cases/:uuid/close-conversation', [
          controllers.AdminModerationCases,
          'closeConversation',
        ])
        // What the loop has learned: per-rule precision, weekly pattern reports.
        router.get('moderation/rules/stats', [controllers.AdminModerationInsights, 'ruleStats'])
        router.get('moderation/pattern-reports', [
          controllers.AdminModerationInsights,
          'patternReports',
        ])
        router.get('moderation/pattern-reports/:uuid', [
          controllers.AdminModerationInsights,
          'patternReport',
        ])
        // Rule modes (off/shadow/enforce) and thresholds at runtime.
        router.get('moderation/rules', [controllers.AdminModerationRules, 'index'])
        router.patch('moderation/rules/:ruleId', [controllers.AdminModerationRules, 'update'])
        // Prohibited-item word lists: built-ins plus admin slang and overrides.
        router.get('moderation/terms', [controllers.AdminModerationTerms, 'index'])
        router.post('moderation/terms', [controllers.AdminModerationTerms, 'store'])
        router.post('moderation/terms/preview', [controllers.AdminModerationTerms, 'preview'])
        router.patch('moderation/terms/:uuid', [controllers.AdminModerationTerms, 'update'])
        // Link domain lists: allow / block / user content, built-ins plus overrides.
        router.get('moderation/domains', [controllers.AdminUrlDomains, 'index'])
        router.put('moderation/domains/:domain', [controllers.AdminUrlDomains, 'update'])
        // Senders' messaging risk profiles: tiers, temporary holds, counters.
        router.get('moderation/profiles', [controllers.AdminMessagingProfiles, 'index'])
        // LLM moderation: mode, calls, cost, and agreement with moderators.
        router.get('moderation/llm-stats', [controllers.AdminLlmModeration, 'stats'])
        // Download an attachment under review (never a rejected one).
        router.get('attachments/:uuid', [controllers.AdminAttachments, 'show'])

        // Runtime configuration (config_admin_service.ts). Versioned configs
        // are drafted, edited until activated, then frozen; rolling back is
        // activating an older version.
        router.get('pricing-configs', [controllers.AdminPricingConfigs, 'index'])
        router.post('pricing-configs/:technology', [controllers.AdminPricingConfigs, 'store'])
        router.get('pricing-configs/:technology/:version', [
          controllers.AdminPricingConfigs,
          'show',
        ])
        router.patch('pricing-configs/:technology/:version', [
          controllers.AdminPricingConfigs,
          'update',
        ])
        router.post('pricing-configs/:technology/:version/preview', [
          controllers.AdminPricingConfigs,
          'preview',
        ])
        router.post('pricing-configs/:technology/:version/activate', [
          controllers.AdminPricingConfigs,
          'activate',
        ])
        router.get('production-time-configs', [controllers.AdminProductionTimeConfigs, 'index'])
        router.post('production-time-configs', [controllers.AdminProductionTimeConfigs, 'store'])
        router.patch('production-time-configs/:version', [
          controllers.AdminProductionTimeConfigs,
          'update',
        ])
        router.post('production-time-configs/:version/activate', [
          controllers.AdminProductionTimeConfigs,
          'activate',
        ])
        router.get('order-routing-configs', [controllers.AdminOrderRoutingConfigs, 'index'])
        router.post('order-routing-configs', [controllers.AdminOrderRoutingConfigs, 'store'])
        router.patch('order-routing-configs/:version', [
          controllers.AdminOrderRoutingConfigs,
          'update',
        ])
        router.post('order-routing-configs/:version/activate', [
          controllers.AdminOrderRoutingConfigs,
          'activate',
        ])
        router.get('materials', [controllers.AdminMaterials, 'index'])
        router.post('materials', [controllers.AdminMaterials, 'store'])
        router.patch('materials/:uuid', [controllers.AdminMaterials, 'update'])
        router.post('materials/:uuid/colors', [controllers.AdminMaterials, 'storeColor'])
        router.patch('material-colors/:uuid', [controllers.AdminMaterials, 'updateColor'])
        router.get('serviceable-countries', [controllers.AdminServiceableCountries, 'index'])
        router.post('serviceable-countries', [controllers.AdminServiceableCountries, 'store'])
        router.patch('serviceable-countries/:code', [
          controllers.AdminServiceableCountries,
          'update',
        ])
      })
      .prefix('admin')
      .as('admin')
      .use([middleware.auth(), middleware.admin()])

    // Provider webhooks - verified entirely by provider signature (see
    // stripe_/paypal_/easypost_webhook_service.ts), not the
    // grant/customer/admin/vendor authorization used everywhere else in this file.
    // Not throttled: invalid-signature requests are cheap to reject, and
    // delivery volume is provider-controlled.
    router
      .group(() => {
        router.post('stripe', [controllers.StripeWebhooks, 'handle'])
        router.post('paypal', [controllers.PaypalWebhooks, 'handle'])
        router.post('easypost', [controllers.EasypostWebhooks, 'handle'])
      })
      .prefix('webhooks')
      .as('webhooks')
  })
  .prefix('/v1')

/*
|--------------------------------------------------------------------------
| Environment variables service
|--------------------------------------------------------------------------
|
| The `Env.create` method creates an instance of the Env service. The
| service validates the environment variables and also cast values
| to JavaScript data types.
|
*/

import { Env } from '@adonisjs/core/env'
import { DateTime } from 'luxon'

export default await Env.create(new URL('../', import.meta.url), {
  // Node
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),

  // App
  APP_KEY: Env.schema.secret(),
  APP_URL: Env.schema.string({ format: 'url', tld: false }),

  // Session
  SESSION_DRIVER: Env.schema.enum(['cookie', 'memory', 'database'] as const),

  /*
  |----------------------------------------------------------
  | Variables for configuring database connection
  |----------------------------------------------------------
  */
  DB_CONNECTION: Env.schema.enum(['pg', 'mysql', 'sqlite', 'mssql', 'libsql'] as const),
  DB_HOST: Env.schema.string({ format: 'host' }),
  DB_PORT: Env.schema.number(),
  DB_USER: Env.schema.string(),
  DB_PASSWORD: Env.schema.string.optional(),
  DB_DATABASE: Env.schema.string(),

  /*
  |----------------------------------------------------------
  | Variables for configuring file storage (AWS S3)
  |----------------------------------------------------------
  */
  AWS_REGION: Env.schema.string(),
  S3_BUCKET: Env.schema.string(),
  S3_FILE_STORAGE_KEY: Env.schema.string(),

  /*
  |----------------------------------------------------------
  | Variables for configuring the drive package
  |----------------------------------------------------------
  */
  DRIVE_DISK: Env.schema.enum(['s3'] as const),

  /*
  |----------------------------------------------------------
  | Variables for the slicing microservice integration
  |----------------------------------------------------------
  | SQS_SLICING_QUEUE_URL is optional for now because the queue/Lambda
  | infra hasn't been provisioned yet - the SQS service no-ops until it's set.
  */
  SQS_SLICING_QUEUE_URL: Env.schema.string.optional(),
  SLICER_CALLBACK_SECRET: Env.schema.string(),

  /*
  |----------------------------------------------------------
  | Variables for configuring the limiter package
  |----------------------------------------------------------
  */
  LIMITER_STORE: Env.schema.enum(['database', 'memory'] as const),

  /*
  |----------------------------------------------------------
  | Instant-quote rate limiting
  |----------------------------------------------------------
  | The instant-quote upload is public and costs money per call (an S3 write
  | plus a slicing Lambda invocation), so it is throttled per IP. Optional
  | with defaults in start/limiter.ts so a missing value can't disable the
  | limit outright.
  */
  INSTANT_QUOTE_RATE_LIMIT_REQUESTS: Env.schema.number.optional(),
  INSTANT_QUOTE_RATE_LIMIT_WINDOW: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Anonymous instant-quote grants and abandoned-project cleanup
  |----------------------------------------------------------
  */
  ANONYMOUS_GRANT_TTL: Env.schema.string.optional(),
  ANONYMOUS_PROJECT_TTL_DAYS: Env.schema.number.optional(),
  PROJECT_PURGE_GRACE_DAYS: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Variables for configuring @adonisjs/queue
  |----------------------------------------------------------
  */
  QUEUE_DRIVER: Env.schema.enum(['redis', 'database', 'sync'] as const),

  /*
  |----------------------------------------------------------
  | Payment/tax provider credentials
  |----------------------------------------------------------
  | All optional for now - no real Stripe/PayPal credentials exist yet.
  | getPaymentGateway/getTaxCalculator always resolve to their in-memory Fake
  | in test env regardless of these, so tests never need them either.
  */
  STRIPE_SECRET_KEY: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  PAYPAL_CLIENT_ID: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  PAYPAL_CLIENT_SECRET: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  PAYPAL_API_BASE_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),

  /*
  |----------------------------------------------------------
  | Payment-provider webhook verification
  |----------------------------------------------------------
  | Unlike the gateway/tax-calculator credentials above, STRIPE_WEBHOOK_SECRET
  | is genuinely exercised in test env (see stripe_webhook_service.ts) - Stripe
  | signature verification is a local HMAC check, so tests use a real secret
  | rather than a Fake. PAYPAL_WEBHOOK_ID is only read by the real PayPal
  | verifier, which test env never uses (see paypal_webhook_service.ts).
  */
  STRIPE_WEBHOOK_SECRET: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  PAYPAL_WEBHOOK_ID: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),

  /*
  |----------------------------------------------------------
  | EasyPost (instant-quote shipping labels)
  |----------------------------------------------------------
  | Labels are bought on MakeXYZ's own EasyPost account. getShippingLabelGateway
  | always resolves to its in-memory Fake in test env, so EASYPOST_API_KEY is
  | never needed there. EASYPOST_WEBHOOK_SECRET *is* exercised in tests -
  | like Stripe's, EasyPost's signature check is a local HMAC (see
  | easypost_webhook_service.ts).
  */
  EASYPOST_API_KEY: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  EASYPOST_WEBHOOK_SECRET: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),

  /*
  |----------------------------------------------------------
  | MakeXYZ ship-from / return address
  |----------------------------------------------------------
  | Every instant-quote label ships from (and returns to) MakeXYZ, never the
  | vendor's own address - see config/shipping.ts. UPS requires an origin
  | phone number.
  */
  MAKEXYZ_SHIP_FROM_NAME: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  MAKEXYZ_SHIP_FROM_COMPANY: Env.schema.string.optional(),
  MAKEXYZ_SHIP_FROM_LINE1: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  MAKEXYZ_SHIP_FROM_LINE2: Env.schema.string.optional(),
  MAKEXYZ_SHIP_FROM_CITY: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  MAKEXYZ_SHIP_FROM_STATE: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  MAKEXYZ_SHIP_FROM_POSTAL_CODE: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  MAKEXYZ_SHIP_FROM_COUNTRY: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  MAKEXYZ_SHIP_FROM_PHONE: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  MAKEXYZ_SHIP_FROM_EMAIL: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Vendor payouts
  |----------------------------------------------------------
  | Payouts go out on Stripe Connect (reusing STRIPE_SECRET_KEY) or PayPal
  | Payouts (reusing the PAYPAL_* credentials). The URLs are where each
  | provider sends the vendor back after onboarding - frontend pages, which
  | then call the matching /v1/vendor/payout-method endpoint. Test env fakes
  | both providers, so none of these are needed there.
  */
  PAYOUT_DEFAULT_HOLD_DAYS: Env.schema.number.optional(),
  // The platform's commission on manual quotes, as a percent of the
  // part/service lines (shipping is exempt), e.g. 15.00. Snapshotted onto
  // each quote when it's sent. The default lives in code
  // (manual_quote_service.ts#commissionRate) so an unset variable can never
  // mean zero.
  MANUAL_QUOTE_COMMISSION_RATE: Env.schema.string.optional(),
  VENDOR_PAYOUT_ONBOARDING_RETURN_URL: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  VENDOR_PAYOUT_ONBOARDING_REFRESH_URL: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  PAYPAL_OAUTH_REDIRECT_URL: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  // https://www.sandbox.paypal.com or https://www.paypal.com
  PAYPAL_AUTHORIZE_BASE_URL: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),

  /*
  |----------------------------------------------------------
  | Vendor onboarding (see docs/VENDOR_ONBOARDING.md)
  |----------------------------------------------------------
  | ACCOUNT_INVITE_URL is the frontend page that handles invitation links
  | (vendor invitation emails link to `${ACCOUNT_INVITE_URL}?link=<signed API path>`).
  | VENDOR_AGREEMENT_VERSION is the vendor agreement currently in force,
  | required everywhere: the app doesn't start without it. Its text lives in
  | makexyz-app (app/agreements/versions/<version>.md).
  | VENDOR_AGREEMENT_EFFECTIVE_AT (ISO date or date-time, read as UTC) is when
  | that version starts gating order acceptance and manual quotes; unset means
  | at once. Vendors can accept it before then. Set and bump it together with
  | the version - see docs/VENDOR_ONBOARDING.md › Agreement versions.
  | VENDOR_AGREEMENT_URL is the frontend page where a vendor accepts it; the
  | re-acceptance emails link there and aren't sent while it's unset.
  | LEGACY_PAYOUT_IMPORT_REQUIRED: whether the server refuses to start until
  | `node ace legacy:import-payout-accounts` has run. Unset means required in
  | production only.
  */
  ACCOUNT_INVITE_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  VENDOR_AGREEMENT_VERSION: Env.schema.string(),
  VENDOR_AGREEMENT_EFFECTIVE_AT: (key: string, value?: string): string | undefined => {
    if (!value) return undefined
    if (!DateTime.fromISO(value, { zone: 'utc' }).isValid) {
      throw new Error(
        `"${key}" must be an ISO date or date-time, e.g. 2027-02-01 (current value: "${value}")`
      )
    }
    return value
  },
  VENDOR_AGREEMENT_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  LEGACY_PAYOUT_IMPORT_REQUIRED: Env.schema.boolean.optional(),

  /*
  |----------------------------------------------------------
  | Transactional mail (Amazon SES via @adonisjs/mail)
  |----------------------------------------------------------
  | SES credentials come from the default AWS chain (AWS_PROFILE locally,
  | the ECS task role in production), same as S3/SQS - no access keys.
  | MAIL_FROM_ADDRESS must be on a domain verified in SES.
  | ACCOUNT_CLAIM_URL is the frontend page that handles guest-claim links
  | (customers get `${ACCOUNT_CLAIM_URL}?link=<signed API path>`).
  | ACCOUNT_VERIFY_EMAIL_URL is the frontend page that handles email
  | verification links, same `?link=<signed API path>` shape.
  | ACCOUNT_SIGNUP_CONFIRM_URL is the frontend page that handles signup
  | confirmation links (same shape); ACCOUNT_LOGIN_URL is the sign-in page,
  | linked from the "you already have an account" email.
  */
  MAIL_MAILER: Env.schema.enum(['ses'] as const),
  MAIL_FROM_NAME: Env.schema.string(),
  MAIL_FROM_ADDRESS: Env.schema.string({ format: 'email' }),
  ACCOUNT_CLAIM_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  ACCOUNT_VERIFY_EMAIL_URL: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  ACCOUNT_SIGNUP_CONFIRM_URL: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  ACCOUNT_LOGIN_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),

  /*
  |----------------------------------------------------------
  | Messaging (see docs/plans/messaging_moderation.md)
  |----------------------------------------------------------
  | MESSAGES_URL is the frontend page for a conversation - notification
  | emails link to `${MESSAGES_URL}/<conversation uuid>`.
  |
  | LINKS_URL is the frontend's "you're leaving MakeXYZ" interstitial: links
  | in messages are never handed out raw, only as `${LINKS_URL}/<token>`,
  | which re-checks the link through GET /v1/links/:token at click time.
  |
  | WEB_RISK_API_KEY is a Google Cloud API key restricted to the Web Risk
  | API. Without it no link gets a reputation, so every link outside the
  | allow list waits for a person (url.reputation_unknown).
  |
  | ATTACHMENT_SCANNER: 'guardduty' reads GuardDuty Malware Protection for
  | S3's result tag on each upload (enable it on the bucket for the
  | `${S3_FILE_STORAGE_KEY}/quarantine/` prefix). 'disabled' (the default,
  | for local dev) sends every attachment to a person instead.
  */
  MESSAGES_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  LINKS_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  WEB_RISK_API_KEY: Env.schema.string.optional(),
  ATTACHMENT_SCANNER: Env.schema.enum.optional(['guardduty', 'disabled'] as const),

  /*
  |----------------------------------------------------------
  | LLM-assisted moderation (Claude on Amazon Bedrock)
  |----------------------------------------------------------
  | Auth is the default AWS credential chain (ECS task role / AWS_PROFILE) -
  | no keys. BEDROCK_REGION is separate from AWS_REGION: pick one that serves
  | the model (in-region or via a US cross-region profile). BEDROCK_MODEL_ID
  | defaults to anthropic.claude-sonnet-5-5; set it to an inference-profile
  | id if the account needs one.
  |
  | LLM_MODERATION_MODE: 'off' (default) - escalations go to a person, as
  | before. 'shadow' - they still go to a person, and the LLM verdict is
  | recorded alongside for comparison. 'enforce' - escalations are held and
  | the verdict decides (confident allow delivers, confident block of a clear
  | category blocks, anything else goes to a person). Run the offline eval
  | (node ace moderation:llm-eval) before enforcing.
  |
  | LLM_SENDER_HOURLY_BUDGET caps calls per sender per hour (default 10);
  | beyond it messages go straight to a person, so nobody can farm LLM spend.
  */
  BEDROCK_REGION: Env.schema.string.optional(),
  BEDROCK_MODEL_ID: Env.schema.string.optional(),
  LLM_MODERATION_MODE: Env.schema.enum.optional(['off', 'shadow', 'enforce'] as const),
  LLM_SENDER_HOURLY_BUDGET: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Vendor directory (docs/plans/manual_quotes.md, section 2)
  |----------------------------------------------------------
  | GOOGLE_GEOCODING_API_KEY is a server-side Google key restricted to the
  | Geocoding API and the Places API (New) (the free ID-only place refresh).
  | Without it nothing is geocoded: vendors stay geocode_status 'pending'
  | and rank on reputation alone, and city-page resolution skips the
  | reverse-geocode fallback.
  |
  | IMAGE_MODERATION: 'rekognition' checks every vendor profile/portfolio
  | image with Rekognition DetectModerationLabels (the task role needs
  | rekognition:DetectModerationLabels). 'disabled' (the default, for local
  | dev) sends every image to a person instead.
  |
  | PUBLIC_ASSET_BASE_URL serves approved vendor images from a public-read
  | prefix (`${S3_FILE_STORAGE_KEY}/public/`, e.g. through CloudFront) as
  | `${PUBLIC_ASSET_BASE_URL}/<key>`. Unset, image URLs are short-lived
  | presigned GETs instead.
  */
  GOOGLE_GEOCODING_API_KEY: Env.schema.string.optional(),
  IMAGE_MODERATION: Env.schema.enum.optional(['rekognition', 'disabled'] as const),
  PUBLIC_ASSET_BASE_URL: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Google Search Console (city-page scoring, manual_quotes.md 2g)
  |----------------------------------------------------------
  | GSC_SERVICE_ACCOUNT_KEY_BASE64 is a secret - inject it through ECS
  | secrets, not plain env. It's the base64 of a Google service account's
  | JSON key; add that service account to the Search Console property as a
  | "Restricted" user. Unset, scoring keeps each page's previous Search
  | Console numbers (or uses a CSV export: node ace seo:score-city-pages
  | --gsc pages.csv).
  |
  | GSC_SITE_URL is the property: 'sc-domain:makexyz.com' (the default) for a
  | domain property, or 'https://www.makexyz.com/' for a URL-prefix one -
  | the wrong form returns 403.
  */
  /*
  | RATINGS_URL is the frontend page for rating a delivered order. Rating
  | requests link account customers to `${RATINGS_URL}?order=<order uuid>`
  | and guests to `${RATINGS_URL}?link=<signed API path>` (stars only, no
  | account needed).
  */
  RATINGS_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  /*
  | INSTANT_QUOTE_URL is the website's instant-quote page (e.g.
  | https://makexyz.com/quote). Quote emails link customers to
  | `${INSTANT_QUOTE_URL}/<project uuid>?access=<project grant>`.
  */
  INSTANT_QUOTE_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  GSC_SERVICE_ACCOUNT_KEY_BASE64: Env.schema.string.optional(),
  GSC_SITE_URL: Env.schema.string.optional(),

  /*
  |----------------------------------------------------------
  | Admin portal sign-in (admin_auth_controller.ts)
  |----------------------------------------------------------
  | Admin powers need a session started by Google sign-in on the admin
  | portal, for an account on ADMIN_GOOGLE_DOMAIN (the Workspace domain,
  | e.g. makexyz.com). ADMIN_APP_URL is the admin portal's origin
  | (e.g. https://admin.makexyz.com). Its proxy forwards /api/v1/* here, so
  | the OAuth redirect URI is `${ADMIN_APP_URL}/api/v1/admin-auth/google/callback`.
  | Unset outside production = admin sign-in is unavailable (fails closed).
  */
  GOOGLE_OAUTH_CLIENT_ID: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  GOOGLE_OAUTH_CLIENT_SECRET: Env.schema.string.optionalWhen(
    () => process.env.NODE_ENV !== 'production'
  ),
  ADMIN_GOOGLE_DOMAIN: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
  ADMIN_APP_URL: Env.schema.string.optionalWhen(() => process.env.NODE_ENV !== 'production'),
})

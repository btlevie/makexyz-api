/*
|--------------------------------------------------------------------------
| Define HTTP limiters
|--------------------------------------------------------------------------
|
| The "limiter.define" method creates an HTTP middleware to apply rate
| limits on a route or a group of routes. Feel free to define as many
| throttle middleware as needed.
|
*/

import app from '@adonisjs/core/services/app'
import limiter from '@adonisjs/limiter/services/main'
import env from '#start/env'

/**
 * limiter.define, except every limiter stands down when NODE_ENV=development.
 * Locally all traffic comes from one IP and the database store keeps counts
 * across restarts, so the limits just get in the way. Test and production
 * still enforce them (tests run with NODE_ENV=test).
 */
const define: typeof limiter.define = (name, builder) =>
  limiter.define(name, (ctx) => (app.inDev ? limiter.noLimit() : builder(ctx)))

export const throttle = define('global', () => {
  return limiter.allowRequests(10).every('1 minute')
})

/**
 * Resending a verification email sends real mail through SES, so it's capped
 * per account (not per IP - the route is authenticated).
 */
export const emailVerificationThrottle = define('emailVerification', (ctx) => {
  return limiter
    .allowRequests(3)
    .every('1 hour')
    .usingKey(`user_${ctx.auth.user?.id ?? ctx.request.ip()}`)
})

/**
 * Signup emails a confirmation link (or an "already have an account" notice)
 * to whatever address is typed, so it's capped per address - nobody can use
 * the form to flood one mailbox.
 */
export const signupThrottle = define('signup', (ctx) => {
  const email = String(ctx.request.input('email') ?? '')
    .trim()
    .toLowerCase()
  return limiter
    .allowRequests(5)
    .every('1 hour')
    .usingKey(`signup_${email || ctx.request.ip()}`)
})

/**
 * Sending messages and starting inquiries, per account. A floor against
 * floods - the per-day inquiry caps and moderation do the real work (see
 * conversation_service.ts).
 */
export const messagingThrottle = define('messaging', (ctx) => {
  return limiter
    .allowRequests(20)
    .every('1 minute')
    .usingKey(`user_${ctx.auth.user?.id ?? ctx.request.ip()}`)
})

/**
 * The public link interstitial, per IP. A click can trigger a live
 * reputation check (Web Risk, redirect following) when the cached verdict has
 * expired, so it's capped like any other call that costs an outbound request.
 */
export const linkThrottle = define('links', (ctx) => {
  return limiter.allowRequests(60).every('1 minute').usingKey(`ip_${ctx.request.ip()}`)
})

/**
 * Attachment uploads, per account: each issues a presigned S3 upload and
 * queues a scan.
 */
export const attachmentThrottle = define('attachments', (ctx) => {
  return limiter
    .allowRequests(30)
    .every('10 minutes')
    .usingKey(`user_${ctx.auth.user?.id ?? ctx.request.ip()}`)
})

/**
 * The instant-quote upload is unauthenticated and costs real money on every
 * call - it writes the model to S3 and invokes the slicing Lambda. Without a
 * cap it is a trivial cost-amplification vector, so this is what makes opening
 * the route safe. Keyed per IP. Only the upload uses this bucket.
 *
 * Defaults are applied here rather than in the env schema so that an unset or
 * removed variable can never silently disable the limit.
 */
export const instantQuoteThrottle = define('instantQuote', () => {
  return limiter
    .allowRequests(env.get('INSTANT_QUOTE_RATE_LIMIT_REQUESTS', 10))
    .every(env.get('INSTANT_QUOTE_RATE_LIMIT_WINDOW', '1 hour'))
})

/*
 * The instant-quote follow-up calls each get their own bucket (the limiter
 * name is the key prefix), sized to what the call costs. Sharing the upload's
 * 10-per-hour bucket meant a customer clicking through a few colors and
 * quantities was locked out of their own quote.
 */

/** A technology change re-enqueues a slicing job (a Lambda invocation), per IP. */
export const instantQuoteResliceThrottle = define('instantQuoteReslice', (ctx) => {
  return limiter.allowRequests(30).every('10 minutes').usingKey(`ip_${ctx.request.ip()}`)
})

/**
 * Edits that only touch the database and reprice (material, color, removing a
 * part, quantities, configure, accept/reopen, email capture), per IP. Configure
 * can call the tax calculator, so this is a floor against floods rather than
 * a cost cap - it should never trip during normal clicking around.
 */
export const instantQuoteEditThrottle = define('instantQuoteEdits', (ctx) => {
  return limiter.allowRequests(60).every('1 minute').usingKey(`ip_${ctx.request.ip()}`)
})

/**
 * "Email me this quote" sends real mail, so each project is capped no matter
 * which IP asks - keeps a leaked quote link from being used to spam the
 * customer.
 */
export const quoteEmailThrottle = define('quoteEmails', (ctx) => {
  return limiter.allowRequests(5).every('24 hours').usingKey(`project_${ctx.params.projectUuid}`)
})

/** Payment-provider calls (pay, PayPal order creation), per IP. */
export const checkoutThrottle = define('checkout', (ctx) => {
  return limiter.allowRequests(10).every('10 minutes').usingKey(`ip_${ctx.request.ip()}`)
})

/**
 * The public vendor directory search, per IP. A search can cost a Google
 * reverse geocode (the city-page fallback), so it's capped like the link
 * interstitial.
 */
export const vendorSearchThrottle = define('vendorSearch', (ctx) => {
  return limiter.allowRequests(60).every('1 minute').usingKey(`ip_${ctx.request.ip()}`)
})

/** Landing-page visits recorded by the frontend, per IP - a floor against log flooding. */
export const landingVisitThrottle = define('landingVisits', (ctx) => {
  return limiter.allowRequests(30).every('1 minute').usingKey(`ip_${ctx.request.ip()}`)
})

/** Vendor profile image uploads, per account: each issues a presigned upload and queues checks. */
export const vendorImageThrottle = define('vendorImages', (ctx) => {
  return limiter
    .allowRequests(20)
    .every('10 minutes')
    .usingKey(`user_${ctx.auth.user?.id ?? ctx.request.ip()}`)
})

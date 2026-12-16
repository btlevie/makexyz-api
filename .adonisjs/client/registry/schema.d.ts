/* eslint-disable prettier/prettier */
/// <reference path="../manifest.d.ts" />

import type { ExtractBody, ExtractErrorResponse, ExtractQuery, ExtractQueryForGet, ExtractResponse } from '@tuyau/core/types'
import type { InferInput, SimpleError } from '@vinejs/vine/types'

export type ParamValue = string | number | bigint | boolean

export interface Registry {
  'event_stream': {
    methods: ["GET","HEAD"]
    pattern: '/__transmit/events'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: unknown
      errorResponse: unknown
    }
  }
  'subscribe': {
    methods: ["POST"]
    pattern: '/__transmit/subscribe'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: unknown
      errorResponse: unknown
    }
  }
  'unsubscribe': {
    methods: ["POST"]
    pattern: '/__transmit/unsubscribe'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: unknown
      errorResponse: unknown
    }
  }
  'auth.access_tokens.store': {
    methods: ["POST"]
    pattern: '/v1/auth/login'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/user').loginValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/user').loginValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'auth.new_customer.store': {
    methods: ["POST"]
    pattern: '/v1/auth/new-customer'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/new_customer').newCustomerValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/new_customer').newCustomerValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/new_customer_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/new_customer_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'auth.signup_confirmations.confirm': {
    methods: ["POST"]
    pattern: '/v1/auth/signup-confirmations/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/signup_confirmations_controller').default['confirm']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/signup_confirmations_controller').default['confirm']>>>
    }
  }
  'auth.invitations.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/auth/invitations/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/invitations_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/invitations_controller').default['show']>>>
    }
  }
  'auth.invitations.accept': {
    methods: ["POST"]
    pattern: '/v1/auth/invitations/:uuid/accept'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/invitation').acceptInvitationValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/invitation').acceptInvitationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/invitations_controller').default['accept']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/invitations_controller').default['accept']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'adminAuth.admin_auth.redirect': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin-auth/google/redirect'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_auth_controller').default['redirect']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_auth_controller').default['redirect']>>>
    }
  }
  'adminAuth.admin_auth.callback': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin-auth/google/callback'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_auth_controller').default['callback']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_auth_controller').default['callback']>>>
    }
  }
  'profile.profile.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/account/profile'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/profile_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/profile_controller').default['show']>>>
    }
  }
  'profile.profile.update': {
    methods: ["PATCH"]
    pattern: '/v1/account/profile'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/user').updateProfileValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/user').updateProfileValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/profile_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/profile_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'profile.access_tokens.destroy': {
    methods: ["POST"]
    pattern: '/v1/account/logout'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/access_tokens_controller').default['destroy']>>>
    }
  }
  'profile.account.destroy': {
    methods: ["DELETE"]
    pattern: '/v1/account'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/user').deleteAccountValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/user').deleteAccountValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/account_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/account_controller').default['destroy']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'profile.account_role.update': {
    methods: ["PUT"]
    pattern: '/v1/account/role'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/user').switchRoleValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/user').switchRoleValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/account_role_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/account_role_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'profile.account_quotes.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/account/quotes'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/account_quotes_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/account_quotes_controller').default['index']>>>
    }
  }
  'profile.account_orders.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/account/orders'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/account_orders_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/account_orders_controller').default['index']>>>
    }
  }
  'profile.addresses.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/account/addresses'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['index']>>>
    }
  }
  'profile.addresses.store': {
    methods: ["POST"]
    pattern: '/v1/account/addresses'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/address').createAddressValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/address').createAddressValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'profile.addresses.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/account/addresses/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['show']>>>
    }
  }
  'profile.addresses.update': {
    methods: ["PATCH"]
    pattern: '/v1/account/addresses/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/address').updateAddressValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/address').updateAddressValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'profile.addresses.destroy': {
    methods: ["DELETE"]
    pattern: '/v1/account/addresses/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/addresses_controller').default['destroy']>>>
    }
  }
  'profile.guest_claims.store': {
    methods: ["POST"]
    pattern: '/v1/account/guest-claims'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/guest_claims_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/guest_claims_controller').default['store']>>>
    }
  }
  'profile.guest_claims.confirm': {
    methods: ["POST"]
    pattern: '/v1/account/guest-claims/:customerUuid/:userUuid'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { customerUuid: ParamValue; userUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/guest_claims_controller').default['confirm']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/guest_claims_controller').default['confirm']>>>
    }
  }
  'profile.email_verifications.store': {
    methods: ["POST"]
    pattern: '/v1/account/email-verification'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/email_verifications_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/email_verifications_controller').default['store']>>>
    }
  }
  'profile.email_verifications.confirm': {
    methods: ["POST"]
    pattern: '/v1/account/email-verification/:userUuid/:emailHash'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { userUuid: ParamValue; emailHash: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/email_verifications_controller').default['confirm']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/email_verifications_controller').default['confirm']>>>
    }
  }
  'projects.project_files.store_instant_quote_files': {
    methods: ["POST"]
    pattern: '/v1/projects/files'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/project_file').uploadProjectFileValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/project_file').uploadProjectFileValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['storeInstantQuoteFiles']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['storeInstantQuoteFiles']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.project_files.update_technology': {
    methods: ["PATCH"]
    pattern: '/v1/projects/files/:uuid/technology'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/project_file').updateProjectFileTechnologyValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/project_file').updateProjectFileTechnologyValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateTechnology']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateTechnology']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.project_files.update_material': {
    methods: ["PATCH"]
    pattern: '/v1/projects/files/:uuid/material'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/project_file').updateProjectFileMaterialValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/project_file').updateProjectFileMaterialValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateMaterial']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateMaterial']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.project_files.update_color': {
    methods: ["PATCH"]
    pattern: '/v1/projects/files/:uuid/color'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/project_file').updateProjectFileColorValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/project_file').updateProjectFileColorValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateColor']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateColor']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.project_files.update_slicing_result': {
    methods: ["PATCH"]
    pattern: '/v1/projects/files/:uuid/slicing-result'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/project_file').sliceResultValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/project_file').sliceResultValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateSlicingResult']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateSlicingResult']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.project_files.update_slicing_progress': {
    methods: ["PATCH"]
    pattern: '/v1/projects/files/:uuid/slicing-progress'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/project_file').slicingProgressValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/project_file').slicingProgressValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateSlicingProgress']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['updateSlicingProgress']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.project_files.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/projects/files/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['show']>>>
    }
  }
  'projects.project_files.preview': {
    methods: ["GET","HEAD"]
    pattern: '/v1/projects/files/:uuid/preview'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['preview']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['preview']>>>
    }
  }
  'projects.project_files.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/projects/:projectUuid/files'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { projectUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['index']>>>
    }
  }
  'projects.project_files.destroy': {
    methods: ["DELETE"]
    pattern: '/v1/projects/files/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/project_files_controller').default['destroy']>>>
    }
  }
  'projects.quotes.store': {
    methods: ["POST"]
    pattern: '/v1/projects/:projectUuid/quotes'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/quote').createQuoteValidator)>>
      paramsTuple: [ParamValue]
      params: { projectUuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/quote').createQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.quotes.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/projects/:projectUuid/quotes'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { projectUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['index']>>>
    }
  }
  'projects.quotes.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['show']>>>
    }
  }
  'projects.quotes.decline': {
    methods: ["PATCH"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/decline'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_quote').declineManualQuoteValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_quote').declineManualQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['decline']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['decline']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.quotes.production_time_options': {
    methods: ["GET","HEAD"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/production-time-options'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['productionTimeOptions']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['productionTimeOptions']>>>
    }
  }
  'projects.quotes.configure': {
    methods: ["PATCH"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/configure'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/quote').configureQuoteValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/quote').configureQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['configure']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['configure']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.quotes.update_quantities': {
    methods: ["PATCH"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/quantities'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/quote').updateQuoteQuantitiesValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/quote').updateQuoteQuantitiesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['updateQuantities']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['updateQuantities']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.quotes.accept': {
    methods: ["PATCH"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/accept'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['accept']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['accept']>>>
    }
  }
  'projects.quotes.reopen': {
    methods: ["PATCH"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/reopen'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['reopen']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['reopen']>>>
    }
  }
  'projects.quotes.submit_review': {
    methods: ["POST"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/submit-review'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/quote').submitQuoteReviewValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/quote').submitQuoteReviewValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['submitReview']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/quotes_controller').default['submitReview']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.checkout_sessions.pay': {
    methods: ["POST"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/pay'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/checkout').payValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/checkout').payValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/checkout_sessions_controller').default['pay']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/checkout_sessions_controller').default['pay']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'projects.checkout_sessions.paypal_order': {
    methods: ["POST"]
    pattern: '/v1/projects/:projectUuid/quotes/:uuid/paypal-order'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/checkout_sessions_controller').default['paypalOrder']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/checkout_sessions_controller').default['paypalOrder']>>>
    }
  }
  'projects.orders.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/projects/:projectUuid/order'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { projectUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/orders_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/orders_controller').default['show']>>>
    }
  }
  'projects.projects.capture_email': {
    methods: ["POST"]
    pattern: '/v1/projects/:projectUuid/email'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/project').captureProjectEmailValidator)>>
      paramsTuple: [ParamValue]
      params: { projectUuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/project').captureProjectEmailValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/projects_controller').default['captureEmail']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/projects_controller').default['captureEmail']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'serviceable_countries.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/serviceable-countries'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/serviceable_countries_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/serviceable_countries_controller').default['index']>>>
    }
  }
  'materials.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/materials'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/materials_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/materials_controller').default['index']>>>
    }
  }
  'messaging.conversations.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/conversations'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['index']>>>
    }
  }
  'messaging.conversations.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/conversations/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['show']>>>
    }
  }
  'messaging.conversations.messages': {
    methods: ["GET","HEAD"]
    pattern: '/v1/conversations/:uuid/messages'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').listMessagesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['messages']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['messages']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'messaging.conversations.store_message': {
    methods: ["POST"]
    pattern: '/v1/conversations/:uuid/messages'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').sendMessageValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').sendMessageValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['storeMessage']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['storeMessage']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'messaging.conversations.mark_read': {
    methods: ["POST"]
    pattern: '/v1/conversations/:uuid/read'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').markReadValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').markReadValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['markRead']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversations_controller').default['markRead']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'messaging.message_reports.store': {
    methods: ["POST"]
    pattern: '/v1/conversations/:uuid/messages/:messageUuid/report'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').reportMessageValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; messageUuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').reportMessageValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/message_reports_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/message_reports_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'messaging.conversation_attachments.store': {
    methods: ["POST"]
    pattern: '/v1/conversations/:uuid/attachments'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').createAttachmentValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').createAttachmentValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversation_attachments_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversation_attachments_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'messaging.conversation_attachments.complete': {
    methods: ["POST"]
    pattern: '/v1/conversations/:uuid/attachments/:attachmentUuid/complete'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; attachmentUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversation_attachments_controller').default['complete']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversation_attachments_controller').default['complete']>>>
    }
  }
  'messaging.conversation_attachments.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/conversations/:uuid/attachments/:attachmentUuid'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; attachmentUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/conversation_attachments_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/conversation_attachments_controller').default['show']>>>
    }
  }
  'messaging.inquiries.store': {
    methods: ["POST"]
    pattern: '/v1/vendors/:vendorUuid/inquiries'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').createInquiryValidator)>>
      paramsTuple: [ParamValue]
      params: { vendorUuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').createInquiryValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/inquiries_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/inquiries_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'links.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/links/:token'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { token: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/links_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/links_controller').default['show']>>>
    }
  }
  'vendors.search': {
    methods: ["POST"]
    pattern: '/v1/vendors/search'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').vendorSearchValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').vendorSearchValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendors_controller').default['search']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendors_controller').default['search']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendors.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendors/:slug'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { slug: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendors_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendors_controller').default['show']>>>
    }
  }
  'vendor_ratings.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendors/:slug/ratings'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { slug: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['index']>>>
    }
  }
  'vendors.similar': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendors/:slug/similar'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { slug: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendors_controller').default['similar']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendors_controller').default['similar']>>>
    }
  }
  'orders.show_by_number': {
    methods: ["GET","HEAD"]
    pattern: '/v1/orders/:orderNumber'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { orderNumber: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/orders_controller').default['showByNumber']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/orders_controller').default['showByNumber']>>>
    }
  }
  'ratings.guest': {
    methods: ["POST"]
    pattern: '/v1/ratings/orders/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_rating').guestRatingValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_rating').guestRatingValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['storeGuest']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['storeGuest']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'ratings.vendor_ratings.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/orders/:uuid/rating'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['show']>>>
    }
  }
  'ratings.vendor_ratings.store': {
    methods: ["POST"]
    pattern: '/v1/orders/:uuid/rating'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_rating').createRatingValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_rating').createRatingValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'ratings.vendor_ratings.update': {
    methods: ["PATCH"]
    pattern: '/v1/orders/:uuid/rating'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_rating').updateRatingValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_rating').updateRatingValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'locations.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/locations'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/locations_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/locations_controller').default['index']>>>
    }
  }
  'locations.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/locations/:slug'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { slug: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/locations_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/locations_controller').default['show']>>>
    }
  }
  'landing_visits.store': {
    methods: ["POST"]
    pattern: '/v1/analytics/landing-visits'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').landingVisitValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').landingVisitValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/landing_visits_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/landing_visits_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'shipping_options.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/shipping-options'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/shipping_option').listShippingOptionsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/shipping_options_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/shipping_options_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_orders.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/orders'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['index']>>>
    }
  }
  'vendor.vendor_orders.active': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/orders/active'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['active']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['active']>>>
    }
  }
  'vendor.vendor_orders.accept': {
    methods: ["PATCH"]
    pattern: '/v1/vendor/orders/:uuid/accept'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['accept']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['accept']>>>
    }
  }
  'vendor.vendor_orders.start_production': {
    methods: ["PATCH"]
    pattern: '/v1/vendor/orders/:uuid/start-production'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['startProduction']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['startProduction']>>>
    }
  }
  'vendor.vendor_orders.ready_to_ship': {
    methods: ["PATCH"]
    pattern: '/v1/vendor/orders/:uuid/ready-to-ship'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['readyToShip']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['readyToShip']>>>
    }
  }
  'vendor.vendor_orders.tracking': {
    methods: ["POST"]
    pattern: '/v1/vendor/orders/:uuid/tracking'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_order').vendorTrackingValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_order').vendorTrackingValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['tracking']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['tracking']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_orders.cancel': {
    methods: ["POST"]
    pattern: '/v1/vendor/orders/:uuid/cancel'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_order').vendorCancelOrderValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_order').vendorCancelOrderValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['cancel']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_orders_controller').default['cancel']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_ratings.vendor_index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/ratings'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['vendorIndex']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['vendorIndex']>>>
    }
  }
  'vendor.vendor_ratings.reply': {
    methods: ["POST"]
    pattern: '/v1/vendor/ratings/:uuid/reply'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_rating').ratingReplyValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_rating').ratingReplyValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['reply']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['reply']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_ratings.report': {
    methods: ["POST"]
    pattern: '/v1/vendor/ratings/:uuid/report'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_rating').ratingReportValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_rating').ratingReportValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['report']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['report']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_ratings.rate_customer': {
    methods: ["POST"]
    pattern: '/v1/vendor/orders/:uuid/customer-rating'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_rating').customerRatingValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_rating').customerRatingValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['rateCustomer']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_ratings_controller').default['rateCustomer']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_shipments.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/orders/:uuid/shipments'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_shipments_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_shipments_controller').default['index']>>>
    }
  }
  'vendor.vendor_shipments.store': {
    methods: ["POST"]
    pattern: '/v1/vendor/orders/:uuid/shipments'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/shipment').createShipmentValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/shipment').createShipmentValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_shipments_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_shipments_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_shipments.void': {
    methods: ["POST"]
    pattern: '/v1/vendor/orders/:uuid/shipments/:shipmentUuid/void'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; shipmentUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_shipments_controller').default['void']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_shipments_controller').default['void']>>>
    }
  }
  'vendor.vendor_payouts.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/payouts'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_payouts_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_payouts_controller').default['index']>>>
    }
  }
  'vendor.vendor_payout_methods.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/payout-method'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['show']>>>
    }
  }
  'vendor.vendor_payout_methods.start_stripe': {
    methods: ["POST"]
    pattern: '/v1/vendor/payout-method/stripe/onboarding'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['startStripe']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['startStripe']>>>
    }
  }
  'vendor.vendor_payout_methods.start_paypal': {
    methods: ["POST"]
    pattern: '/v1/vendor/payout-method/paypal/connect'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['startPaypal']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['startPaypal']>>>
    }
  }
  'vendor.vendor_payout_methods.complete_paypal': {
    methods: ["POST"]
    pattern: '/v1/vendor/payout-method/paypal/callback'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_payout').paypalConnectCallbackValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_payout').paypalConnectCallbackValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['completePaypal']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_payout_methods_controller').default['completePaypal']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_addresses.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/addresses'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['index']>>>
    }
  }
  'vendor.vendor_addresses.store': {
    methods: ["POST"]
    pattern: '/v1/vendor/addresses'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/address').createAddressValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/address').createAddressValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_addresses.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/addresses/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['show']>>>
    }
  }
  'vendor.vendor_addresses.update': {
    methods: ["PATCH"]
    pattern: '/v1/vendor/addresses/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/address').updateAddressValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/address').updateAddressValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_addresses.destroy': {
    methods: ["DELETE"]
    pattern: '/v1/vendor/addresses/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_addresses_controller').default['destroy']>>>
    }
  }
  'vendor.vendor_onboarding.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/onboarding'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['show']>>>
    }
  }
  'vendor.vendor_onboarding.update_profile': {
    methods: ["PATCH"]
    pattern: '/v1/vendor/onboarding/profile'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_onboarding').updateVendorProfileValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_onboarding').updateVendorProfileValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['updateProfile']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['updateProfile']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_onboarding.set_capabilities': {
    methods: ["PUT"]
    pattern: '/v1/vendor/onboarding/capabilities'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_onboarding').setVendorCapabilitiesValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_onboarding').setVendorCapabilitiesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['setCapabilities']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['setCapabilities']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_onboarding.accept_agreement': {
    methods: ["POST"]
    pattern: '/v1/vendor/onboarding/agreement'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_onboarding').acceptVendorAgreementValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_onboarding').acceptVendorAgreementValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['acceptAgreement']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['acceptAgreement']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_onboarding.upload_tax': {
    methods: ["PUT"]
    pattern: '/v1/vendor/onboarding/tax'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_onboarding').uploadVendorTaxDocumentValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_onboarding').uploadVendorTaxDocumentValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['uploadTax']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['uploadTax']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_onboarding.submit': {
    methods: ["POST"]
    pattern: '/v1/vendor/onboarding/submit'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['submit']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_onboarding_controller').default['submit']>>>
    }
  }
  'vendor.vendor_profile.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/profile'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['show']>>>
    }
  }
  'vendor.vendor_profile.update': {
    methods: ["PATCH"]
    pattern: '/v1/vendor/profile'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').updatePublicProfileValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').updatePublicProfileValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_profile.set_services': {
    methods: ["PUT"]
    pattern: '/v1/vendor/profile/services'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').setVendorServicesValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').setVendorServicesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['setServices']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['setServices']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_profile.set_prices': {
    methods: ["PUT"]
    pattern: '/v1/vendor/profile/prices'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').setIndicativePricesValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').setIndicativePricesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['setPrices']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['setPrices']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_profile.create_image': {
    methods: ["POST"]
    pattern: '/v1/vendor/profile/images'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').createVendorImageValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').createVendorImageValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['createImage']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['createImage']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_profile.reorder_images': {
    methods: ["PUT"]
    pattern: '/v1/vendor/profile/images/order'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').reorderPortfolioValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').reorderPortfolioValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['reorderImages']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['reorderImages']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_profile.complete_image': {
    methods: ["POST"]
    pattern: '/v1/vendor/profile/images/:uuid/complete'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['completeImage']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['completeImage']>>>
    }
  }
  'vendor.vendor_profile.destroy_image': {
    methods: ["DELETE"]
    pattern: '/v1/vendor/profile/images/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['destroyImage']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_profile_controller').default['destroyImage']>>>
    }
  }
  'vendor.vendor_manual_projects.store': {
    methods: ["POST"]
    pattern: '/v1/vendor/inquiries/:conversationUuid/project'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_project').createManualProjectValidator)>>
      paramsTuple: [ParamValue]
      params: { conversationUuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_project').createManualProjectValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_manual_projects.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/projects'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['index']>>>
    }
  }
  'vendor.vendor_manual_projects.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/projects/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['show']>>>
    }
  }
  'vendor.vendor_manual_projects.add_files': {
    methods: ["POST"]
    pattern: '/v1/vendor/projects/:uuid/files'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_project').addManualProjectFilesValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_project').addManualProjectFilesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['addFiles']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['addFiles']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_manual_projects.download_file': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/projects/:uuid/files/:fileUuid/download'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; fileUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['downloadFile']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['downloadFile']>>>
    }
  }
  'vendor.vendor_manual_projects.destroy_file': {
    methods: ["DELETE"]
    pattern: '/v1/vendor/projects/:uuid/files/:fileUuid'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; fileUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['destroyFile']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_projects_controller').default['destroyFile']>>>
    }
  }
  'vendor.vendor_manual_quotes.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/projects/:projectUuid/quotes'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { projectUuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['index']>>>
    }
  }
  'vendor.vendor_manual_quotes.store': {
    methods: ["POST"]
    pattern: '/v1/vendor/projects/:projectUuid/quotes'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_quote').createManualQuoteValidator)>>
      paramsTuple: [ParamValue]
      params: { projectUuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_quote').createManualQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_manual_quotes.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/vendor/projects/:projectUuid/quotes/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['show']>>>
    }
  }
  'vendor.vendor_manual_quotes.update': {
    methods: ["PATCH"]
    pattern: '/v1/vendor/projects/:projectUuid/quotes/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_quote').updateManualQuoteValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_quote').updateManualQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_manual_quotes.destroy': {
    methods: ["DELETE"]
    pattern: '/v1/vendor/projects/:projectUuid/quotes/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['destroy']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['destroy']>>>
    }
  }
  'vendor.vendor_manual_quotes.send': {
    methods: ["POST"]
    pattern: '/v1/vendor/projects/:projectUuid/quotes/:uuid/send'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_quote').sendManualQuoteValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { projectUuid: ParamValue; uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_quote').sendManualQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['send']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_manual_quotes_controller').default['send']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_conversations.decline': {
    methods: ["POST"]
    pattern: '/v1/vendor/conversations/:uuid/decline'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').declineInquiryValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').declineInquiryValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_conversations_controller').default['decline']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_conversations_controller').default['decline']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'vendor.vendor_conversations.block_customer': {
    methods: ["POST"]
    pattern: '/v1/vendor/conversations/:uuid/block-customer'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').closeConversationValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').closeConversationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/vendor_conversations_controller').default['blockCustomer']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/vendor_conversations_controller').default['blockCustomer']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_quotes.needs_review': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/quotes/needs-review'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_quotes_controller').default['needsReview']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_quotes_controller').default['needsReview']>>>
    }
  }
  'admin.admin_orders.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/orders'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/admin_search').adminListOrdersValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_orders.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/orders/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['show']>>>
    }
  }
  'admin.admin_orders.refund': {
    methods: ["POST"]
    pattern: '/v1/admin/orders/:uuid/refund'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_order').adminRefundOrderValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_order').adminRefundOrderValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['refund']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['refund']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_orders.mark_delivered': {
    methods: ["POST"]
    pattern: '/v1/admin/orders/:uuid/mark-delivered'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/manual_order').adminMarkDeliveredValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/manual_order').adminMarkDeliveredValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['markDelivered']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_orders_controller').default['markDelivered']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_quotes.split': {
    methods: ["POST"]
    pattern: '/v1/admin/quotes/:uuid/split'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_quote').splitQuoteValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_quote').splitQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_quotes_controller').default['split']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_quotes_controller').default['split']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_quotes.price': {
    methods: ["POST"]
    pattern: '/v1/admin/quotes/:uuid/price'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_quote').priceReviewedQuoteValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_quote').priceReviewedQuoteValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_quotes_controller').default['price']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_quotes_controller').default['price']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendor_payouts.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/payouts'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['index']>>>
    }
  }
  'admin.admin_vendor_payouts.release': {
    methods: ["POST"]
    pattern: '/v1/admin/payouts/:uuid/release'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_payout').releasePayoutValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_payout').releasePayoutValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['release']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['release']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendor_payouts.cancel': {
    methods: ["POST"]
    pattern: '/v1/admin/payouts/:uuid/cancel'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['cancel']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['cancel']>>>
    }
  }
  'admin.admin_vendor_payouts.retry': {
    methods: ["POST"]
    pattern: '/v1/admin/payouts/:uuid/retry'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['retry']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['retry']>>>
    }
  }
  'admin.admin_vendor_payouts.rates': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/vendors/:uuid/payout-rates'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['rates']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['rates']>>>
    }
  }
  'admin.admin_vendor_payouts.update_rates': {
    methods: ["PUT"]
    pattern: '/v1/admin/vendors/:uuid/payout-rates'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_payout').payoutRatesValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_payout').payoutRatesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['updateRates']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['updateRates']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendor_payouts.update_vendor': {
    methods: ["PATCH"]
    pattern: '/v1/admin/vendors/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_payout').updateVendorPayoutSettingsValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_payout').updateVendorPayoutSettingsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['updateVendor']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_payouts_controller').default['updateVendor']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_invitations.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/invitations'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['index']>>>
    }
  }
  'admin.admin_invitations.store': {
    methods: ["POST"]
    pattern: '/v1/admin/invitations'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/invitation').createInvitationValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/invitation').createInvitationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_invitations.resend': {
    methods: ["POST"]
    pattern: '/v1/admin/invitations/:uuid/resend'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['resend']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['resend']>>>
    }
  }
  'admin.admin_invitations.revoke': {
    methods: ["POST"]
    pattern: '/v1/admin/invitations/:uuid/revoke'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['revoke']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_invitations_controller').default['revoke']>>>
    }
  }
  'admin.admin_vendors.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/vendors'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['index']>>>
    }
  }
  'admin.admin_vendors.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/vendors/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['show']>>>
    }
  }
  'admin.admin_vendors.review_capability': {
    methods: ["PATCH"]
    pattern: '/v1/admin/vendors/:uuid/capabilities/:technology'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_vendor').reviewCapabilityValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; technology: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_vendor').reviewCapabilityValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['reviewCapability']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['reviewCapability']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendors.review_service': {
    methods: ["PATCH"]
    pattern: '/v1/admin/vendors/:uuid/services/:service/review'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_vendor').reviewServiceValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; service: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_vendor').reviewServiceValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['reviewService']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['reviewService']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendors.tax_document': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/vendors/:uuid/tax/document'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['taxDocument']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['taxDocument']>>>
    }
  }
  'admin.admin_vendors.verify_tax': {
    methods: ["POST"]
    pattern: '/v1/admin/vendors/:uuid/tax/verify'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['verifyTax']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['verifyTax']>>>
    }
  }
  'admin.admin_vendors.reject_tax': {
    methods: ["POST"]
    pattern: '/v1/admin/vendors/:uuid/tax/reject'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_vendor').rejectTaxDocumentValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_vendor').rejectTaxDocumentValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['rejectTax']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['rejectTax']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendors.activate': {
    methods: ["POST"]
    pattern: '/v1/admin/vendors/:uuid/activate'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['activate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['activate']>>>
    }
  }
  'admin.admin_vendors.suspend': {
    methods: ["POST"]
    pattern: '/v1/admin/vendors/:uuid/suspend'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_vendor').suspendVendorValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_vendor').suspendVendorValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['suspend']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['suspend']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendors.reinstate': {
    methods: ["POST"]
    pattern: '/v1/admin/vendors/:uuid/reinstate'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['reinstate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['reinstate']>>>
    }
  }
  'admin.admin_vendors.link_legacy_payout': {
    methods: ["POST"]
    pattern: '/v1/admin/vendors/:uuid/legacy-payout-account'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_vendor').linkLegacyPayoutValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_vendor').linkLegacyPayoutValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['linkLegacyPayout']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendors_controller').default['linkLegacyPayout']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_users.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/users'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/admin_search').adminListUsersValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_users.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/users/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['show']>>>
    }
  }
  'admin.admin_users.suspend': {
    methods: ["POST"]
    pattern: '/v1/admin/users/:uuid/suspend'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_vendor').suspendVendorValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_vendor').suspendVendorValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['suspend']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['suspend']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_users.reinstate': {
    methods: ["POST"]
    pattern: '/v1/admin/users/:uuid/reinstate'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['reinstate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_users_controller').default['reinstate']>>>
    }
  }
  'admin.admin_vendor_profiles.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/vendors/:uuid/profile'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['show']>>>
    }
  }
  'admin.admin_vendor_profiles.unpublish': {
    methods: ["POST"]
    pattern: '/v1/admin/vendors/:uuid/profile/unpublish'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').adminUnpublishProfileValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').adminUnpublishProfileValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['unpublish']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['unpublish']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendor_profiles.set_service': {
    methods: ["PATCH"]
    pattern: '/v1/admin/vendors/:uuid/services/:service'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').adminSetServiceValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { uuid: ParamValue; service: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').adminSetServiceValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['setService']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['setService']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_vendor_profiles.show_image': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/vendor-images/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['showImage']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['showImage']>>>
    }
  }
  'admin.admin_location_candidates.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/location-candidates'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_location_candidates_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_location_candidates_controller').default['index']>>>
    }
  }
  'admin.admin_location_candidates.action': {
    methods: ["POST"]
    pattern: '/v1/admin/location-candidates/:uuid/action'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/location_candidate').actionLocationCandidateValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/location_candidate').actionLocationCandidateValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_location_candidates_controller').default['action']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_location_candidates_controller').default['action']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_location_candidates.dismiss': {
    methods: ["POST"]
    pattern: '/v1/admin/location-candidates/:uuid/dismiss'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_location_candidates_controller').default['dismiss']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_location_candidates_controller').default['dismiss']>>>
    }
  }
  'admin.admin_vendor_profiles.reject_image': {
    methods: ["POST"]
    pattern: '/v1/admin/vendor-images/:uuid/reject'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/vendor_directory').adminUnpublishProfileValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/vendor_directory').adminUnpublishProfileValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['rejectImage']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_vendor_profiles_controller').default['rejectImage']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_conversations.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/conversations'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').adminListConversationsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_conversations_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_conversations_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_conversations.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/conversations/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_conversations_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_conversations_controller').default['show']>>>
    }
  }
  'admin.admin_moderation_cases.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/cases'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').adminListCasesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_cases.approve': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/cases/:uuid/approve'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['approve']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['approve']>>>
    }
  }
  'admin.admin_moderation_cases.block': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/cases/:uuid/block'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['block']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['block']>>>
    }
  }
  'admin.admin_moderation_cases.restrict': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/cases/:uuid/restrict'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').restrictSubjectValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').restrictSubjectValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['restrict']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['restrict']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_cases.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/cases/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['show']>>>
    }
  }
  'admin.admin_moderation_cases.claim': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/cases/:uuid/claim'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['claim']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['claim']>>>
    }
  }
  'admin.admin_moderation_cases.release': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/cases/:uuid/release'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['release']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['release']>>>
    }
  }
  'admin.admin_moderation_cases.label': {
    methods: ["PATCH"]
    pattern: '/v1/admin/moderation/cases/:uuid/label'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').labelCaseValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').labelCaseValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['label']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['label']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_cases.warn': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/cases/:uuid/warn'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').warnSubjectValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').warnSubjectValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['warn']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['warn']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_cases.close_conversation': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/cases/:uuid/close-conversation'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').closeCaseConversationValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').closeCaseConversationValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['closeConversation']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_cases_controller').default['closeConversation']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_insights.rule_stats': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/rules/stats'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').statsWindowValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_insights_controller').default['ruleStats']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_insights_controller').default['ruleStats']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_insights.pattern_reports': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/pattern-reports'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_insights_controller').default['patternReports']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_insights_controller').default['patternReports']>>>
    }
  }
  'admin.admin_moderation_insights.pattern_report': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/pattern-reports/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_insights_controller').default['patternReport']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_insights_controller').default['patternReport']>>>
    }
  }
  'admin.admin_moderation_rules.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/rules'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_rules_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_rules_controller').default['index']>>>
    }
  }
  'admin.admin_moderation_rules.update': {
    methods: ["PATCH"]
    pattern: '/v1/admin/moderation/rules/:ruleId'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').updateRuleValidator)>>
      paramsTuple: [ParamValue]
      params: { ruleId: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').updateRuleValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_rules_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_rules_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_terms.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/terms'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').listTermsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_terms.store': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/terms'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').addTermValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').addTermValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_terms.preview': {
    methods: ["POST"]
    pattern: '/v1/admin/moderation/terms/preview'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').previewTermValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').previewTermValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['preview']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['preview']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_moderation_terms.update': {
    methods: ["PATCH"]
    pattern: '/v1/admin/moderation/terms/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').updateTermValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').updateTermValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_moderation_terms_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_url_domains.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/domains'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').listDomainsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_url_domains_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_url_domains_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_url_domains.update': {
    methods: ["PUT"]
    pattern: '/v1/admin/moderation/domains/:domain'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/messaging').updateDomainValidator)>>
      paramsTuple: [ParamValue]
      params: { domain: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/messaging').updateDomainValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_url_domains_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_url_domains_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_messaging_profiles.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/profiles'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').adminListProfilesValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_messaging_profiles_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_messaging_profiles_controller').default['index']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_llm_moderation.stats': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/moderation/llm-stats'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: ExtractQueryForGet<InferInput<(typeof import('#validators/messaging').llmStatsValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_llm_moderation_controller').default['stats']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_llm_moderation_controller').default['stats']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_attachments.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/attachments/:uuid'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_attachments_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_attachments_controller').default['show']>>>
    }
  }
  'admin.admin_pricing_configs.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/pricing-configs'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['index']>>>
    }
  }
  'admin.admin_pricing_configs.store': {
    methods: ["POST"]
    pattern: '/v1/admin/pricing-configs/:technology'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').createPricingDraftValidator)>>
      paramsTuple: [ParamValue]
      params: { technology: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').createPricingDraftValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_pricing_configs.show': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/pricing-configs/:technology/:version'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { technology: ParamValue; version: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['show']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['show']>>>
    }
  }
  'admin.admin_pricing_configs.update': {
    methods: ["PATCH"]
    pattern: '/v1/admin/pricing-configs/:technology/:version'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').updatePricingDraftValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { technology: ParamValue; version: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').updatePricingDraftValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_pricing_configs.preview': {
    methods: ["POST"]
    pattern: '/v1/admin/pricing-configs/:technology/:version/preview'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').previewPricingValidator)>>
      paramsTuple: [ParamValue, ParamValue]
      params: { technology: ParamValue; version: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').previewPricingValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['preview']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['preview']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_pricing_configs.activate': {
    methods: ["POST"]
    pattern: '/v1/admin/pricing-configs/:technology/:version/activate'
    types: {
      body: {}
      paramsTuple: [ParamValue, ParamValue]
      params: { technology: ParamValue; version: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['activate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_pricing_configs_controller').default['activate']>>>
    }
  }
  'admin.admin_production_time_configs.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/production-time-configs'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['index']>>>
    }
  }
  'admin.admin_production_time_configs.store': {
    methods: ["POST"]
    pattern: '/v1/admin/production-time-configs'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').createProductionTimeDraftValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').createProductionTimeDraftValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_production_time_configs.update': {
    methods: ["PATCH"]
    pattern: '/v1/admin/production-time-configs/:version'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').updateProductionTimeDraftValidator)>>
      paramsTuple: [ParamValue]
      params: { version: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').updateProductionTimeDraftValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_production_time_configs.activate': {
    methods: ["POST"]
    pattern: '/v1/admin/production-time-configs/:version/activate'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { version: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['activate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_production_time_configs_controller').default['activate']>>>
    }
  }
  'admin.admin_order_routing_configs.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/order-routing-configs'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['index']>>>
    }
  }
  'admin.admin_order_routing_configs.store': {
    methods: ["POST"]
    pattern: '/v1/admin/order-routing-configs'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').createRoutingDraftValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').createRoutingDraftValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_order_routing_configs.update': {
    methods: ["PATCH"]
    pattern: '/v1/admin/order-routing-configs/:version'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').updateRoutingDraftValidator)>>
      paramsTuple: [ParamValue]
      params: { version: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').updateRoutingDraftValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_order_routing_configs.activate': {
    methods: ["POST"]
    pattern: '/v1/admin/order-routing-configs/:version/activate'
    types: {
      body: {}
      paramsTuple: [ParamValue]
      params: { version: ParamValue }
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['activate']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_order_routing_configs_controller').default['activate']>>>
    }
  }
  'admin.admin_materials.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/materials'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['index']>>>
    }
  }
  'admin.admin_materials.store': {
    methods: ["POST"]
    pattern: '/v1/admin/materials'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').createMaterialValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').createMaterialValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_materials.update': {
    methods: ["PATCH"]
    pattern: '/v1/admin/materials/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').updateMaterialValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').updateMaterialValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_materials.store_color': {
    methods: ["POST"]
    pattern: '/v1/admin/materials/:uuid/colors'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').createColorValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').createColorValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['storeColor']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['storeColor']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_materials.update_color': {
    methods: ["PATCH"]
    pattern: '/v1/admin/material-colors/:uuid'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').updateColorValidator)>>
      paramsTuple: [ParamValue]
      params: { uuid: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').updateColorValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['updateColor']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_materials_controller').default['updateColor']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_serviceable_countries.index': {
    methods: ["GET","HEAD"]
    pattern: '/v1/admin/serviceable-countries'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_serviceable_countries_controller').default['index']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_serviceable_countries_controller').default['index']>>>
    }
  }
  'admin.admin_serviceable_countries.store': {
    methods: ["POST"]
    pattern: '/v1/admin/serviceable-countries'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').createServiceableCountryValidator)>>
      paramsTuple: []
      params: {}
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').createServiceableCountryValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_serviceable_countries_controller').default['store']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_serviceable_countries_controller').default['store']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'admin.admin_serviceable_countries.update': {
    methods: ["PATCH"]
    pattern: '/v1/admin/serviceable-countries/:code'
    types: {
      body: ExtractBody<InferInput<(typeof import('#validators/admin_config').updateServiceableCountryValidator)>>
      paramsTuple: [ParamValue]
      params: { code: ParamValue }
      query: ExtractQuery<InferInput<(typeof import('#validators/admin_config').updateServiceableCountryValidator)>>
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/admin_serviceable_countries_controller').default['update']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/admin_serviceable_countries_controller').default['update']>>> | { status: 422; response: { errors: SimpleError[] } }
    }
  }
  'webhooks.stripe_webhooks': {
    methods: ["POST"]
    pattern: '/v1/webhooks/stripe'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/stripe_webhooks_controller').default['handle']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/stripe_webhooks_controller').default['handle']>>>
    }
  }
  'webhooks.paypal_webhooks': {
    methods: ["POST"]
    pattern: '/v1/webhooks/paypal'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/paypal_webhooks_controller').default['handle']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/paypal_webhooks_controller').default['handle']>>>
    }
  }
  'webhooks.easypost_webhooks': {
    methods: ["POST"]
    pattern: '/v1/webhooks/easypost'
    types: {
      body: {}
      paramsTuple: []
      params: {}
      query: {}
      response: ExtractResponse<Awaited<ReturnType<import('#controllers/easypost_webhooks_controller').default['handle']>>>
      errorResponse: ExtractErrorResponse<Awaited<ReturnType<import('#controllers/easypost_webhooks_controller').default['handle']>>>
    }
  }
}

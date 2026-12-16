/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  eventStream: typeof routes['event_stream']
  subscribe: typeof routes['subscribe']
  unsubscribe: typeof routes['unsubscribe']
  auth: {
    accessTokens: {
      store: typeof routes['auth.access_tokens.store']
    }
    newCustomer: {
      store: typeof routes['auth.new_customer.store']
    }
    signupConfirmations: {
      confirm: typeof routes['auth.signup_confirmations.confirm']
    }
    invitations: {
      show: typeof routes['auth.invitations.show']
      accept: typeof routes['auth.invitations.accept']
    }
  }
  adminAuth: {
    adminAuth: {
      redirect: typeof routes['adminAuth.admin_auth.redirect']
      callback: typeof routes['adminAuth.admin_auth.callback']
    }
  }
  profile: {
    profile: {
      show: typeof routes['profile.profile.show']
      update: typeof routes['profile.profile.update']
    }
    accessTokens: {
      destroy: typeof routes['profile.access_tokens.destroy']
    }
    account: {
      destroy: typeof routes['profile.account.destroy']
    }
    accountRole: {
      update: typeof routes['profile.account_role.update']
    }
    accountQuotes: {
      index: typeof routes['profile.account_quotes.index']
    }
    accountOrders: {
      index: typeof routes['profile.account_orders.index']
    }
    addresses: {
      index: typeof routes['profile.addresses.index']
      store: typeof routes['profile.addresses.store']
      show: typeof routes['profile.addresses.show']
      update: typeof routes['profile.addresses.update']
      destroy: typeof routes['profile.addresses.destroy']
    }
    guestClaims: {
      store: typeof routes['profile.guest_claims.store']
      confirm: typeof routes['profile.guest_claims.confirm']
    }
    emailVerifications: {
      store: typeof routes['profile.email_verifications.store']
      confirm: typeof routes['profile.email_verifications.confirm']
    }
  }
  projects: {
    projectFiles: {
      storeInstantQuoteFiles: typeof routes['projects.project_files.store_instant_quote_files']
      updateTechnology: typeof routes['projects.project_files.update_technology']
      updateMaterial: typeof routes['projects.project_files.update_material']
      updateColor: typeof routes['projects.project_files.update_color']
      updateSlicingResult: typeof routes['projects.project_files.update_slicing_result']
      updateSlicingProgress: typeof routes['projects.project_files.update_slicing_progress']
      show: typeof routes['projects.project_files.show']
      preview: typeof routes['projects.project_files.preview']
      index: typeof routes['projects.project_files.index']
      destroy: typeof routes['projects.project_files.destroy']
    }
    quotes: {
      store: typeof routes['projects.quotes.store']
      index: typeof routes['projects.quotes.index']
      show: typeof routes['projects.quotes.show']
      decline: typeof routes['projects.quotes.decline']
      productionTimeOptions: typeof routes['projects.quotes.production_time_options']
      configure: typeof routes['projects.quotes.configure']
      updateQuantities: typeof routes['projects.quotes.update_quantities']
      accept: typeof routes['projects.quotes.accept']
      reopen: typeof routes['projects.quotes.reopen']
      submitReview: typeof routes['projects.quotes.submit_review']
    }
    checkoutSessions: {
      pay: typeof routes['projects.checkout_sessions.pay']
      paypalOrder: typeof routes['projects.checkout_sessions.paypal_order']
    }
    orders: {
      show: typeof routes['projects.orders.show']
    }
    projects: {
      captureEmail: typeof routes['projects.projects.capture_email']
    }
  }
  serviceableCountries: {
    index: typeof routes['serviceable_countries.index']
  }
  materials: {
    index: typeof routes['materials.index']
  }
  messaging: {
    conversations: {
      index: typeof routes['messaging.conversations.index']
      show: typeof routes['messaging.conversations.show']
      messages: typeof routes['messaging.conversations.messages']
      storeMessage: typeof routes['messaging.conversations.store_message']
      markRead: typeof routes['messaging.conversations.mark_read']
    }
    messageReports: {
      store: typeof routes['messaging.message_reports.store']
    }
    conversationAttachments: {
      store: typeof routes['messaging.conversation_attachments.store']
      complete: typeof routes['messaging.conversation_attachments.complete']
      show: typeof routes['messaging.conversation_attachments.show']
    }
    inquiries: {
      store: typeof routes['messaging.inquiries.store']
    }
  }
  links: {
    show: typeof routes['links.show']
  }
  vendors: {
    search: typeof routes['vendors.search']
    show: typeof routes['vendors.show']
    similar: typeof routes['vendors.similar']
  }
  vendorRatings: {
    index: typeof routes['vendor_ratings.index']
  }
  orders: {
    showByNumber: typeof routes['orders.show_by_number']
  }
  ratings: {
    guest: typeof routes['ratings.guest']
    vendorRatings: {
      show: typeof routes['ratings.vendor_ratings.show']
      store: typeof routes['ratings.vendor_ratings.store']
      update: typeof routes['ratings.vendor_ratings.update']
    }
  }
  locations: {
    index: typeof routes['locations.index']
    show: typeof routes['locations.show']
  }
  landingVisits: {
    store: typeof routes['landing_visits.store']
  }
  shippingOptions: {
    index: typeof routes['shipping_options.index']
  }
  vendor: {
    vendorOrders: {
      index: typeof routes['vendor.vendor_orders.index']
      active: typeof routes['vendor.vendor_orders.active']
      accept: typeof routes['vendor.vendor_orders.accept']
      startProduction: typeof routes['vendor.vendor_orders.start_production']
      readyToShip: typeof routes['vendor.vendor_orders.ready_to_ship']
      tracking: typeof routes['vendor.vendor_orders.tracking']
      cancel: typeof routes['vendor.vendor_orders.cancel']
    }
    vendorRatings: {
      vendorIndex: typeof routes['vendor.vendor_ratings.vendor_index']
      reply: typeof routes['vendor.vendor_ratings.reply']
      report: typeof routes['vendor.vendor_ratings.report']
      rateCustomer: typeof routes['vendor.vendor_ratings.rate_customer']
    }
    vendorShipments: {
      index: typeof routes['vendor.vendor_shipments.index']
      store: typeof routes['vendor.vendor_shipments.store']
      void: typeof routes['vendor.vendor_shipments.void']
    }
    vendorPayouts: {
      index: typeof routes['vendor.vendor_payouts.index']
    }
    vendorPayoutMethods: {
      show: typeof routes['vendor.vendor_payout_methods.show']
      startStripe: typeof routes['vendor.vendor_payout_methods.start_stripe']
      startPaypal: typeof routes['vendor.vendor_payout_methods.start_paypal']
      completePaypal: typeof routes['vendor.vendor_payout_methods.complete_paypal']
    }
    vendorAddresses: {
      index: typeof routes['vendor.vendor_addresses.index']
      store: typeof routes['vendor.vendor_addresses.store']
      show: typeof routes['vendor.vendor_addresses.show']
      update: typeof routes['vendor.vendor_addresses.update']
      destroy: typeof routes['vendor.vendor_addresses.destroy']
    }
    vendorOnboarding: {
      show: typeof routes['vendor.vendor_onboarding.show']
      updateProfile: typeof routes['vendor.vendor_onboarding.update_profile']
      setCapabilities: typeof routes['vendor.vendor_onboarding.set_capabilities']
      acceptAgreement: typeof routes['vendor.vendor_onboarding.accept_agreement']
      uploadTax: typeof routes['vendor.vendor_onboarding.upload_tax']
      submit: typeof routes['vendor.vendor_onboarding.submit']
    }
    vendorProfile: {
      show: typeof routes['vendor.vendor_profile.show']
      update: typeof routes['vendor.vendor_profile.update']
      setServices: typeof routes['vendor.vendor_profile.set_services']
      setPrices: typeof routes['vendor.vendor_profile.set_prices']
      createImage: typeof routes['vendor.vendor_profile.create_image']
      reorderImages: typeof routes['vendor.vendor_profile.reorder_images']
      completeImage: typeof routes['vendor.vendor_profile.complete_image']
      destroyImage: typeof routes['vendor.vendor_profile.destroy_image']
    }
    vendorManualProjects: {
      store: typeof routes['vendor.vendor_manual_projects.store']
      index: typeof routes['vendor.vendor_manual_projects.index']
      show: typeof routes['vendor.vendor_manual_projects.show']
      addFiles: typeof routes['vendor.vendor_manual_projects.add_files']
      downloadFile: typeof routes['vendor.vendor_manual_projects.download_file']
      destroyFile: typeof routes['vendor.vendor_manual_projects.destroy_file']
    }
    vendorManualQuotes: {
      index: typeof routes['vendor.vendor_manual_quotes.index']
      store: typeof routes['vendor.vendor_manual_quotes.store']
      show: typeof routes['vendor.vendor_manual_quotes.show']
      update: typeof routes['vendor.vendor_manual_quotes.update']
      destroy: typeof routes['vendor.vendor_manual_quotes.destroy']
      send: typeof routes['vendor.vendor_manual_quotes.send']
    }
    vendorConversations: {
      decline: typeof routes['vendor.vendor_conversations.decline']
      blockCustomer: typeof routes['vendor.vendor_conversations.block_customer']
    }
  }
  admin: {
    adminQuotes: {
      needsReview: typeof routes['admin.admin_quotes.needs_review']
      split: typeof routes['admin.admin_quotes.split']
      price: typeof routes['admin.admin_quotes.price']
    }
    adminOrders: {
      index: typeof routes['admin.admin_orders.index']
      show: typeof routes['admin.admin_orders.show']
      refund: typeof routes['admin.admin_orders.refund']
      markDelivered: typeof routes['admin.admin_orders.mark_delivered']
    }
    adminVendorPayouts: {
      index: typeof routes['admin.admin_vendor_payouts.index']
      release: typeof routes['admin.admin_vendor_payouts.release']
      cancel: typeof routes['admin.admin_vendor_payouts.cancel']
      retry: typeof routes['admin.admin_vendor_payouts.retry']
      rates: typeof routes['admin.admin_vendor_payouts.rates']
      updateRates: typeof routes['admin.admin_vendor_payouts.update_rates']
      updateVendor: typeof routes['admin.admin_vendor_payouts.update_vendor']
    }
    adminInvitations: {
      index: typeof routes['admin.admin_invitations.index']
      store: typeof routes['admin.admin_invitations.store']
      resend: typeof routes['admin.admin_invitations.resend']
      revoke: typeof routes['admin.admin_invitations.revoke']
    }
    adminVendors: {
      index: typeof routes['admin.admin_vendors.index']
      show: typeof routes['admin.admin_vendors.show']
      reviewCapability: typeof routes['admin.admin_vendors.review_capability']
      reviewService: typeof routes['admin.admin_vendors.review_service']
      taxDocument: typeof routes['admin.admin_vendors.tax_document']
      verifyTax: typeof routes['admin.admin_vendors.verify_tax']
      rejectTax: typeof routes['admin.admin_vendors.reject_tax']
      activate: typeof routes['admin.admin_vendors.activate']
      suspend: typeof routes['admin.admin_vendors.suspend']
      reinstate: typeof routes['admin.admin_vendors.reinstate']
      linkLegacyPayout: typeof routes['admin.admin_vendors.link_legacy_payout']
    }
    adminUsers: {
      index: typeof routes['admin.admin_users.index']
      show: typeof routes['admin.admin_users.show']
      suspend: typeof routes['admin.admin_users.suspend']
      reinstate: typeof routes['admin.admin_users.reinstate']
    }
    adminVendorProfiles: {
      show: typeof routes['admin.admin_vendor_profiles.show']
      unpublish: typeof routes['admin.admin_vendor_profiles.unpublish']
      setService: typeof routes['admin.admin_vendor_profiles.set_service']
      showImage: typeof routes['admin.admin_vendor_profiles.show_image']
      rejectImage: typeof routes['admin.admin_vendor_profiles.reject_image']
    }
    adminLocationCandidates: {
      index: typeof routes['admin.admin_location_candidates.index']
      action: typeof routes['admin.admin_location_candidates.action']
      dismiss: typeof routes['admin.admin_location_candidates.dismiss']
    }
    adminConversations: {
      index: typeof routes['admin.admin_conversations.index']
      show: typeof routes['admin.admin_conversations.show']
    }
    adminModerationCases: {
      index: typeof routes['admin.admin_moderation_cases.index']
      approve: typeof routes['admin.admin_moderation_cases.approve']
      block: typeof routes['admin.admin_moderation_cases.block']
      restrict: typeof routes['admin.admin_moderation_cases.restrict']
      show: typeof routes['admin.admin_moderation_cases.show']
      claim: typeof routes['admin.admin_moderation_cases.claim']
      release: typeof routes['admin.admin_moderation_cases.release']
      label: typeof routes['admin.admin_moderation_cases.label']
      warn: typeof routes['admin.admin_moderation_cases.warn']
      closeConversation: typeof routes['admin.admin_moderation_cases.close_conversation']
    }
    adminModerationInsights: {
      ruleStats: typeof routes['admin.admin_moderation_insights.rule_stats']
      patternReports: typeof routes['admin.admin_moderation_insights.pattern_reports']
      patternReport: typeof routes['admin.admin_moderation_insights.pattern_report']
    }
    adminModerationRules: {
      index: typeof routes['admin.admin_moderation_rules.index']
      update: typeof routes['admin.admin_moderation_rules.update']
    }
    adminModerationTerms: {
      index: typeof routes['admin.admin_moderation_terms.index']
      store: typeof routes['admin.admin_moderation_terms.store']
      preview: typeof routes['admin.admin_moderation_terms.preview']
      update: typeof routes['admin.admin_moderation_terms.update']
    }
    adminUrlDomains: {
      index: typeof routes['admin.admin_url_domains.index']
      update: typeof routes['admin.admin_url_domains.update']
    }
    adminMessagingProfiles: {
      index: typeof routes['admin.admin_messaging_profiles.index']
    }
    adminLlmModeration: {
      stats: typeof routes['admin.admin_llm_moderation.stats']
    }
    adminAttachments: {
      show: typeof routes['admin.admin_attachments.show']
    }
    adminPricingConfigs: {
      index: typeof routes['admin.admin_pricing_configs.index']
      store: typeof routes['admin.admin_pricing_configs.store']
      show: typeof routes['admin.admin_pricing_configs.show']
      update: typeof routes['admin.admin_pricing_configs.update']
      preview: typeof routes['admin.admin_pricing_configs.preview']
      activate: typeof routes['admin.admin_pricing_configs.activate']
    }
    adminProductionTimeConfigs: {
      index: typeof routes['admin.admin_production_time_configs.index']
      store: typeof routes['admin.admin_production_time_configs.store']
      update: typeof routes['admin.admin_production_time_configs.update']
      activate: typeof routes['admin.admin_production_time_configs.activate']
    }
    adminOrderRoutingConfigs: {
      index: typeof routes['admin.admin_order_routing_configs.index']
      store: typeof routes['admin.admin_order_routing_configs.store']
      update: typeof routes['admin.admin_order_routing_configs.update']
      activate: typeof routes['admin.admin_order_routing_configs.activate']
    }
    adminMaterials: {
      index: typeof routes['admin.admin_materials.index']
      store: typeof routes['admin.admin_materials.store']
      update: typeof routes['admin.admin_materials.update']
      storeColor: typeof routes['admin.admin_materials.store_color']
      updateColor: typeof routes['admin.admin_materials.update_color']
    }
    adminServiceableCountries: {
      index: typeof routes['admin.admin_serviceable_countries.index']
      store: typeof routes['admin.admin_serviceable_countries.store']
      update: typeof routes['admin.admin_serviceable_countries.update']
    }
  }
  webhooks: {
    stripeWebhooks: typeof routes['webhooks.stripe_webhooks']
    paypalWebhooks: typeof routes['webhooks.paypal_webhooks']
    easypostWebhooks: typeof routes['webhooks.easypost_webhooks']
  }
}

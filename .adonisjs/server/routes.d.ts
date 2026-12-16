import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'event_stream': { paramsTuple?: []; params?: {} }
    'subscribe': { paramsTuple?: []; params?: {} }
    'unsubscribe': { paramsTuple?: []; params?: {} }
    'auth.access_tokens.store': { paramsTuple?: []; params?: {} }
    'auth.new_customer.store': { paramsTuple?: []; params?: {} }
    'auth.signup_confirmations.confirm': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'auth.invitations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'auth.invitations.accept': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'adminAuth.admin_auth.redirect': { paramsTuple?: []; params?: {} }
    'adminAuth.admin_auth.callback': { paramsTuple?: []; params?: {} }
    'profile.profile.show': { paramsTuple?: []; params?: {} }
    'profile.profile.update': { paramsTuple?: []; params?: {} }
    'profile.access_tokens.destroy': { paramsTuple?: []; params?: {} }
    'profile.account.destroy': { paramsTuple?: []; params?: {} }
    'profile.account_role.update': { paramsTuple?: []; params?: {} }
    'profile.account_quotes.index': { paramsTuple?: []; params?: {} }
    'profile.account_orders.index': { paramsTuple?: []; params?: {} }
    'profile.addresses.index': { paramsTuple?: []; params?: {} }
    'profile.addresses.store': { paramsTuple?: []; params?: {} }
    'profile.addresses.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'profile.addresses.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'profile.addresses.destroy': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'profile.guest_claims.store': { paramsTuple?: []; params?: {} }
    'profile.guest_claims.confirm': { paramsTuple: [ParamValue,ParamValue]; params: {'customerUuid': ParamValue,'userUuid': ParamValue} }
    'profile.email_verifications.store': { paramsTuple?: []; params?: {} }
    'profile.email_verifications.confirm': { paramsTuple: [ParamValue,ParamValue]; params: {'userUuid': ParamValue,'emailHash': ParamValue} }
    'projects.project_files.store_instant_quote_files': { paramsTuple?: []; params?: {} }
    'projects.project_files.update_technology': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_material': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_color': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_slicing_result': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_slicing_progress': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.preview': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.project_files.destroy': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.quotes.store': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.quotes.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.quotes.show': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.decline': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.production_time_options': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.configure': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.update_quantities': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.accept': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.reopen': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.submit_review': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.checkout_sessions.pay': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.checkout_sessions.paypal_order': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.orders.show': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.projects.capture_email': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'serviceable_countries.index': { paramsTuple?: []; params?: {} }
    'materials.index': { paramsTuple?: []; params?: {} }
    'messaging.conversations.index': { paramsTuple?: []; params?: {} }
    'messaging.conversations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversations.messages': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversations.store_message': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversations.mark_read': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.message_reports.store': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'messageUuid': ParamValue} }
    'messaging.conversation_attachments.store': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversation_attachments.complete': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'attachmentUuid': ParamValue} }
    'messaging.conversation_attachments.show': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'attachmentUuid': ParamValue} }
    'messaging.inquiries.store': { paramsTuple: [ParamValue]; params: {'vendorUuid': ParamValue} }
    'links.show': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'vendors.search': { paramsTuple?: []; params?: {} }
    'vendors.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'vendor_ratings.index': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'vendors.similar': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'orders.show_by_number': { paramsTuple: [ParamValue]; params: {'orderNumber': ParamValue} }
    'ratings.guest': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'ratings.vendor_ratings.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'ratings.vendor_ratings.store': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'ratings.vendor_ratings.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'locations.index': { paramsTuple?: []; params?: {} }
    'locations.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'landing_visits.store': { paramsTuple?: []; params?: {} }
    'shipping_options.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.active': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.accept': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.start_production': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.ready_to_ship': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.tracking': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.cancel': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_ratings.vendor_index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_ratings.reply': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_ratings.report': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_ratings.rate_customer': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_shipments.index': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_shipments.store': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_shipments.void': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'shipmentUuid': ParamValue} }
    'vendor.vendor_payouts.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.start_stripe': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.start_paypal': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.complete_paypal': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.store': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_addresses.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_addresses.destroy': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_onboarding.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.update_profile': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.set_capabilities': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.accept_agreement': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.upload_tax': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.submit': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.update': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.set_services': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.set_prices': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.create_image': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.reorder_images': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.complete_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_profile.destroy_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_projects.store': { paramsTuple: [ParamValue]; params: {'conversationUuid': ParamValue} }
    'vendor.vendor_manual_projects.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_manual_projects.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_projects.add_files': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_projects.download_file': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'fileUuid': ParamValue} }
    'vendor.vendor_manual_projects.destroy_file': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'fileUuid': ParamValue} }
    'vendor.vendor_manual_quotes.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'vendor.vendor_manual_quotes.store': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'vendor.vendor_manual_quotes.show': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'vendor.vendor_manual_quotes.update': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'vendor.vendor_manual_quotes.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'vendor.vendor_manual_quotes.send': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'vendor.vendor_conversations.decline': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_conversations.block_customer': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_quotes.needs_review': { paramsTuple?: []; params?: {} }
    'admin.admin_orders.index': { paramsTuple?: []; params?: {} }
    'admin.admin_orders.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_orders.refund': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_orders.mark_delivered': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_quotes.split': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_quotes.price': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendor_payouts.release': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.cancel': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.retry': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.rates': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.update_rates': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.update_vendor': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin.admin_invitations.store': { paramsTuple?: []; params?: {} }
    'admin.admin_invitations.resend': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_invitations.revoke': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendors.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.review_capability': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'technology': ParamValue} }
    'admin.admin_vendors.review_service': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'service': ParamValue} }
    'admin.admin_vendors.tax_document': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.verify_tax': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.reject_tax': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.activate': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.suspend': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.reinstate': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.link_legacy_payout': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_users.index': { paramsTuple?: []; params?: {} }
    'admin.admin_users.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_users.suspend': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_users.reinstate': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.unpublish': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.set_service': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'service': ParamValue} }
    'admin.admin_vendor_profiles.show_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_location_candidates.index': { paramsTuple?: []; params?: {} }
    'admin.admin_location_candidates.action': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_location_candidates.dismiss': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.reject_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_conversations.index': { paramsTuple?: []; params?: {} }
    'admin.admin_conversations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.index': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_cases.approve': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.block': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.restrict': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.claim': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.release': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.label': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.warn': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.close_conversation': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_insights.rule_stats': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_insights.pattern_reports': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_insights.pattern_report': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_rules.index': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_rules.update': { paramsTuple: [ParamValue]; params: {'ruleId': ParamValue} }
    'admin.admin_moderation_terms.index': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_terms.store': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_terms.preview': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_terms.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_url_domains.index': { paramsTuple?: []; params?: {} }
    'admin.admin_url_domains.update': { paramsTuple: [ParamValue]; params: {'domain': ParamValue} }
    'admin.admin_messaging_profiles.index': { paramsTuple?: []; params?: {} }
    'admin.admin_llm_moderation.stats': { paramsTuple?: []; params?: {} }
    'admin.admin_attachments.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_pricing_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_pricing_configs.store': { paramsTuple: [ParamValue]; params: {'technology': ParamValue} }
    'admin.admin_pricing_configs.show': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_pricing_configs.update': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_pricing_configs.preview': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_pricing_configs.activate': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_production_time_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_production_time_configs.store': { paramsTuple?: []; params?: {} }
    'admin.admin_production_time_configs.update': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_production_time_configs.activate': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_order_routing_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_order_routing_configs.store': { paramsTuple?: []; params?: {} }
    'admin.admin_order_routing_configs.update': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_order_routing_configs.activate': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_materials.index': { paramsTuple?: []; params?: {} }
    'admin.admin_materials.store': { paramsTuple?: []; params?: {} }
    'admin.admin_materials.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_materials.store_color': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_materials.update_color': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_serviceable_countries.index': { paramsTuple?: []; params?: {} }
    'admin.admin_serviceable_countries.store': { paramsTuple?: []; params?: {} }
    'admin.admin_serviceable_countries.update': { paramsTuple: [ParamValue]; params: {'code': ParamValue} }
    'webhooks.stripe_webhooks': { paramsTuple?: []; params?: {} }
    'webhooks.paypal_webhooks': { paramsTuple?: []; params?: {} }
    'webhooks.easypost_webhooks': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'event_stream': { paramsTuple?: []; params?: {} }
    'auth.invitations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'adminAuth.admin_auth.redirect': { paramsTuple?: []; params?: {} }
    'adminAuth.admin_auth.callback': { paramsTuple?: []; params?: {} }
    'profile.profile.show': { paramsTuple?: []; params?: {} }
    'profile.account_quotes.index': { paramsTuple?: []; params?: {} }
    'profile.account_orders.index': { paramsTuple?: []; params?: {} }
    'profile.addresses.index': { paramsTuple?: []; params?: {} }
    'profile.addresses.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.preview': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.quotes.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.quotes.show': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.production_time_options': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.orders.show': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'serviceable_countries.index': { paramsTuple?: []; params?: {} }
    'materials.index': { paramsTuple?: []; params?: {} }
    'messaging.conversations.index': { paramsTuple?: []; params?: {} }
    'messaging.conversations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversations.messages': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversation_attachments.show': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'attachmentUuid': ParamValue} }
    'links.show': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'vendors.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'vendor_ratings.index': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'vendors.similar': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'orders.show_by_number': { paramsTuple: [ParamValue]; params: {'orderNumber': ParamValue} }
    'ratings.vendor_ratings.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'locations.index': { paramsTuple?: []; params?: {} }
    'locations.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'shipping_options.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.active': { paramsTuple?: []; params?: {} }
    'vendor.vendor_ratings.vendor_index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_shipments.index': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_payouts.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_onboarding.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_manual_projects.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_manual_projects.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_projects.download_file': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'fileUuid': ParamValue} }
    'vendor.vendor_manual_quotes.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'vendor.vendor_manual_quotes.show': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'admin.admin_quotes.needs_review': { paramsTuple?: []; params?: {} }
    'admin.admin_orders.index': { paramsTuple?: []; params?: {} }
    'admin.admin_orders.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendor_payouts.rates': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendors.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendors.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.tax_document': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_users.index': { paramsTuple?: []; params?: {} }
    'admin.admin_users.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.show_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_location_candidates.index': { paramsTuple?: []; params?: {} }
    'admin.admin_conversations.index': { paramsTuple?: []; params?: {} }
    'admin.admin_conversations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.index': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_cases.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_insights.rule_stats': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_insights.pattern_reports': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_insights.pattern_report': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_rules.index': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_terms.index': { paramsTuple?: []; params?: {} }
    'admin.admin_url_domains.index': { paramsTuple?: []; params?: {} }
    'admin.admin_messaging_profiles.index': { paramsTuple?: []; params?: {} }
    'admin.admin_llm_moderation.stats': { paramsTuple?: []; params?: {} }
    'admin.admin_attachments.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_pricing_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_pricing_configs.show': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_production_time_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_order_routing_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_materials.index': { paramsTuple?: []; params?: {} }
    'admin.admin_serviceable_countries.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'event_stream': { paramsTuple?: []; params?: {} }
    'auth.invitations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'adminAuth.admin_auth.redirect': { paramsTuple?: []; params?: {} }
    'adminAuth.admin_auth.callback': { paramsTuple?: []; params?: {} }
    'profile.profile.show': { paramsTuple?: []; params?: {} }
    'profile.account_quotes.index': { paramsTuple?: []; params?: {} }
    'profile.account_orders.index': { paramsTuple?: []; params?: {} }
    'profile.addresses.index': { paramsTuple?: []; params?: {} }
    'profile.addresses.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.preview': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.quotes.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.quotes.show': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.production_time_options': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.orders.show': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'serviceable_countries.index': { paramsTuple?: []; params?: {} }
    'materials.index': { paramsTuple?: []; params?: {} }
    'messaging.conversations.index': { paramsTuple?: []; params?: {} }
    'messaging.conversations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversations.messages': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversation_attachments.show': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'attachmentUuid': ParamValue} }
    'links.show': { paramsTuple: [ParamValue]; params: {'token': ParamValue} }
    'vendors.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'vendor_ratings.index': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'vendors.similar': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'orders.show_by_number': { paramsTuple: [ParamValue]; params: {'orderNumber': ParamValue} }
    'ratings.vendor_ratings.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'locations.index': { paramsTuple?: []; params?: {} }
    'locations.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'shipping_options.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.active': { paramsTuple?: []; params?: {} }
    'vendor.vendor_ratings.vendor_index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_shipments.index': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_payouts.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_onboarding.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.show': { paramsTuple?: []; params?: {} }
    'vendor.vendor_manual_projects.index': { paramsTuple?: []; params?: {} }
    'vendor.vendor_manual_projects.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_projects.download_file': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'fileUuid': ParamValue} }
    'vendor.vendor_manual_quotes.index': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'vendor.vendor_manual_quotes.show': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'admin.admin_quotes.needs_review': { paramsTuple?: []; params?: {} }
    'admin.admin_orders.index': { paramsTuple?: []; params?: {} }
    'admin.admin_orders.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendor_payouts.rates': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_invitations.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendors.index': { paramsTuple?: []; params?: {} }
    'admin.admin_vendors.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.tax_document': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_users.index': { paramsTuple?: []; params?: {} }
    'admin.admin_users.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.show_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_location_candidates.index': { paramsTuple?: []; params?: {} }
    'admin.admin_conversations.index': { paramsTuple?: []; params?: {} }
    'admin.admin_conversations.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.index': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_cases.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_insights.rule_stats': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_insights.pattern_reports': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_insights.pattern_report': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_rules.index': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_terms.index': { paramsTuple?: []; params?: {} }
    'admin.admin_url_domains.index': { paramsTuple?: []; params?: {} }
    'admin.admin_messaging_profiles.index': { paramsTuple?: []; params?: {} }
    'admin.admin_llm_moderation.stats': { paramsTuple?: []; params?: {} }
    'admin.admin_attachments.show': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_pricing_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_pricing_configs.show': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_production_time_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_order_routing_configs.index': { paramsTuple?: []; params?: {} }
    'admin.admin_materials.index': { paramsTuple?: []; params?: {} }
    'admin.admin_serviceable_countries.index': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'subscribe': { paramsTuple?: []; params?: {} }
    'unsubscribe': { paramsTuple?: []; params?: {} }
    'auth.access_tokens.store': { paramsTuple?: []; params?: {} }
    'auth.new_customer.store': { paramsTuple?: []; params?: {} }
    'auth.signup_confirmations.confirm': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'auth.invitations.accept': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'profile.access_tokens.destroy': { paramsTuple?: []; params?: {} }
    'profile.addresses.store': { paramsTuple?: []; params?: {} }
    'profile.guest_claims.store': { paramsTuple?: []; params?: {} }
    'profile.guest_claims.confirm': { paramsTuple: [ParamValue,ParamValue]; params: {'customerUuid': ParamValue,'userUuid': ParamValue} }
    'profile.email_verifications.store': { paramsTuple?: []; params?: {} }
    'profile.email_verifications.confirm': { paramsTuple: [ParamValue,ParamValue]; params: {'userUuid': ParamValue,'emailHash': ParamValue} }
    'projects.project_files.store_instant_quote_files': { paramsTuple?: []; params?: {} }
    'projects.quotes.store': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'projects.quotes.submit_review': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.checkout_sessions.pay': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.checkout_sessions.paypal_order': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.projects.capture_email': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'messaging.conversations.store_message': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversations.mark_read': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.message_reports.store': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'messageUuid': ParamValue} }
    'messaging.conversation_attachments.store': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'messaging.conversation_attachments.complete': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'attachmentUuid': ParamValue} }
    'messaging.inquiries.store': { paramsTuple: [ParamValue]; params: {'vendorUuid': ParamValue} }
    'vendors.search': { paramsTuple?: []; params?: {} }
    'ratings.guest': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'ratings.vendor_ratings.store': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'landing_visits.store': { paramsTuple?: []; params?: {} }
    'vendor.vendor_orders.tracking': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.cancel': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_ratings.reply': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_ratings.report': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_ratings.rate_customer': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_shipments.store': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_shipments.void': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'shipmentUuid': ParamValue} }
    'vendor.vendor_payout_methods.start_stripe': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.start_paypal': { paramsTuple?: []; params?: {} }
    'vendor.vendor_payout_methods.complete_paypal': { paramsTuple?: []; params?: {} }
    'vendor.vendor_addresses.store': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.accept_agreement': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.submit': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.create_image': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.complete_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_projects.store': { paramsTuple: [ParamValue]; params: {'conversationUuid': ParamValue} }
    'vendor.vendor_manual_projects.add_files': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_quotes.store': { paramsTuple: [ParamValue]; params: {'projectUuid': ParamValue} }
    'vendor.vendor_manual_quotes.send': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'vendor.vendor_conversations.decline': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_conversations.block_customer': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_orders.refund': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_orders.mark_delivered': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_quotes.split': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_quotes.price': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.release': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.cancel': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_payouts.retry': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_invitations.store': { paramsTuple?: []; params?: {} }
    'admin.admin_invitations.resend': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_invitations.revoke': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.verify_tax': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.reject_tax': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.activate': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.suspend': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.reinstate': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.link_legacy_payout': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_users.suspend': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_users.reinstate': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.unpublish': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_location_candidates.action': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_location_candidates.dismiss': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendor_profiles.reject_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.approve': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.block': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.restrict': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.claim': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.release': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.warn': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_cases.close_conversation': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_terms.store': { paramsTuple?: []; params?: {} }
    'admin.admin_moderation_terms.preview': { paramsTuple?: []; params?: {} }
    'admin.admin_pricing_configs.store': { paramsTuple: [ParamValue]; params: {'technology': ParamValue} }
    'admin.admin_pricing_configs.preview': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_pricing_configs.activate': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_production_time_configs.store': { paramsTuple?: []; params?: {} }
    'admin.admin_production_time_configs.activate': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_order_routing_configs.store': { paramsTuple?: []; params?: {} }
    'admin.admin_order_routing_configs.activate': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_materials.store': { paramsTuple?: []; params?: {} }
    'admin.admin_materials.store_color': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_serviceable_countries.store': { paramsTuple?: []; params?: {} }
    'webhooks.stripe_webhooks': { paramsTuple?: []; params?: {} }
    'webhooks.paypal_webhooks': { paramsTuple?: []; params?: {} }
    'webhooks.easypost_webhooks': { paramsTuple?: []; params?: {} }
  }
  PATCH: {
    'profile.profile.update': { paramsTuple?: []; params?: {} }
    'profile.addresses.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_technology': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_material': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_color': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_slicing_result': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.update_slicing_progress': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.quotes.decline': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.configure': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.update_quantities': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.accept': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'projects.quotes.reopen': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'ratings.vendor_ratings.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.accept': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.start_production': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_orders.ready_to_ship': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_addresses.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_onboarding.update_profile': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.update': { paramsTuple?: []; params?: {} }
    'vendor.vendor_manual_quotes.update': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
    'admin.admin_vendor_payouts.update_vendor': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_vendors.review_capability': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'technology': ParamValue} }
    'admin.admin_vendors.review_service': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'service': ParamValue} }
    'admin.admin_vendor_profiles.set_service': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'service': ParamValue} }
    'admin.admin_moderation_cases.label': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_moderation_rules.update': { paramsTuple: [ParamValue]; params: {'ruleId': ParamValue} }
    'admin.admin_moderation_terms.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_pricing_configs.update': { paramsTuple: [ParamValue,ParamValue]; params: {'technology': ParamValue,'version': ParamValue} }
    'admin.admin_production_time_configs.update': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_order_routing_configs.update': { paramsTuple: [ParamValue]; params: {'version': ParamValue} }
    'admin.admin_materials.update': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_materials.update_color': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_serviceable_countries.update': { paramsTuple: [ParamValue]; params: {'code': ParamValue} }
  }
  DELETE: {
    'profile.account.destroy': { paramsTuple?: []; params?: {} }
    'profile.addresses.destroy': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'projects.project_files.destroy': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_addresses.destroy': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_profile.destroy_image': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'vendor.vendor_manual_projects.destroy_file': { paramsTuple: [ParamValue,ParamValue]; params: {'uuid': ParamValue,'fileUuid': ParamValue} }
    'vendor.vendor_manual_quotes.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'projectUuid': ParamValue,'uuid': ParamValue} }
  }
  PUT: {
    'profile.account_role.update': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.set_capabilities': { paramsTuple?: []; params?: {} }
    'vendor.vendor_onboarding.upload_tax': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.set_services': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.set_prices': { paramsTuple?: []; params?: {} }
    'vendor.vendor_profile.reorder_images': { paramsTuple?: []; params?: {} }
    'admin.admin_vendor_payouts.update_rates': { paramsTuple: [ParamValue]; params: {'uuid': ParamValue} }
    'admin.admin_url_domains.update': { paramsTuple: [ParamValue]; params: {'domain': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}
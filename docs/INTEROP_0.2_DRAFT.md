# Contract 0.2 — provider draft

Source: PR Jogja Trans.md supplied 25 November 2026, not the missing master 01_KONTRAK_INTEROP_0.2.md. This branch is **draft, not approved for production**. Do not merge before cross-team agreement on wire names and staging validation.

Implemented: six authenticated routes; one vehicle per hold, 15-minute hold, 5-minute signed offer; partner-owned idempotency/externalRef; shared inventory including legacy bookings, active holds and staff stock checks; atomic D1 hold-to-booking batch; confirm leaves staff status recorded and payment unpaid. No destination, PII in provider response, payment collection or cancellation after confirmation. Release is not rollback of confirmed rental.

Provisional wire choices to verify: GET offers uses startDate/endDate/type/withDriver/units=1 and returns {provider, offers}; POST holds accepts {offerId, externalRef, consent, customer:{name,phone}}; status response uses reservationState/paymentState/fulfillmentState, expiresAt, voucher; confirm/release are POST with stable Idempotency-Key. Offer expiry 5 min is an implementation choice, not specified in the supplied PR. Same externalRef per partner maps to a single vehicle hold. Current catalog capacity and inclusive rental-date rules retained. Offer signing uses a separate provider secret.

Secrets (configure only in staging/approved Cloudflare deployment): INTEROP_PARTNER_HOTEL_TOKEN, INTEROP_PARTNER_WISATA_TOKEN, INTEROP_PARTNER_ITINERARY_TOKEN, INTEROP_OFFER_SIGNING_KEY (separate random signing key >=32 characters). Never expose token values or share in chat. No production deployment is requested by this draft. Existing schema deploy is additive. Local CI fixtures are not real credentials.

Outstanding gates: obtain authoritative Contract 0.2 and agree reserved vs operational dispatch mapping, validate exact enum/offer shape and customer fields, local CI, real staging cross-test with dummy customer, evidence persistence after restart, no production transaction. Existing endpoints are retained. Full Saga and after-confirm cancellation remain outside provider scope.

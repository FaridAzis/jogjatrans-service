# Phase 2 add-on consumer preparation (not activated)

This draft is restricted to JogjaTrans. PR_TRANSPORTASI.md explicitly places the booking clients after successful cross-service staging tests. This branch does not expose any HTTP route, change existing rental checkout, write to a database, modify the other team's repositories, or enable production/staging booking. Keep it as a draft until the gate is met.

The server-only Rust adapter implements the six provider operations using the current JogjaStay lodging provider and the supplied Wisata patch. The master YAML is missing: the observed wire format and fixtures are provisional, not Contract 0.2 certification.

- Hotel dates are checkout-exclusive and quantity is one. Ticket dates are single-day with quantity 1–20 (from the patch).
- Hotel needs name and phone; Wisata needs name and email. Only those required fields are sent, with affirmative consent.
- A fixed approved origin is required, with a separate token per partner. Staging Hotel cannot fall back to production; Wisata staging origin has not been provided.
- No requests are issued without INTEROP_CROSS_TEST_APPROVED=true plus HOTEL_DIRECT_BOOKING_ENABLED=true or WISATA_DIRECT_BOOKING_ENABLED=true. No flags are set in Wrangler configuration. Secret bindings HOTEL_INTEROP_TOKEN and WISATA_INTEROP_TOKEN must be provisioned only by authorized maintainers after the gate.
- Validate readiness, durable storage, provider/entity, offer period, stock, simulated prices, response identity and voucher. Reject redirects; classify unexpected results as unknown rather than retry blindly.
- The adapter accepts the caller's stable externalRef and idempotency key. The draft D1 journal (db/phase2-addon-journal.sql) stores immutable offer, request hash, provider hold ID, voucher code and action intent, without raw contact data. Rust reserve_hold/finish/reconcile use stable keys and CAS revisions; a timeout retains the pending action and status is checked before retries. The migration is not applied and no public checkout wiring exists. One order per provider per rental is a conservative provisional constraint until the master contract clarifies multiple tickets or rebooking.

Remaining acceptance work after the team gate:
1. Obtain authoritative YAML, checker and scenarios. Reconcile this provisional adapter against them.
2. Confirm approved provider origins, bindings and scoped credentials. Do not use production for synthetic bookings.
3. Apply the draft journal only to isolated staging after approval. Wire the adapter and journal into the rental checkout with consent UI, explicit price selection and stable keys. Do not add endpoints outside the agreed contract. Reconcile UNKNOWN outcomes through status/replay; release only active holds; never auto-cancel a confirmed booking.
4. Exercise real cross-provider staging and browser flows, including retries, partial failure, expiry and stock. Only then enable and release the approved functionality.

SQLite fixtures test the additive journal schema, restart persistence and concurrent confirm/release rejection. Native fixtures in src/addon_interop.rs cover origin isolation, capabilities, date/consent/contact validation, response classification and mismatched hold/voucher identity. Existing PR CI retains frontend, contract, Worker build and disposable D1 regressions.

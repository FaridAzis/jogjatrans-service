# Phase 2 add-on consumer preparation (not activated)

This draft is restricted to JogjaTrans. PR_TRANSPORTASI.md explicitly places the booking clients after successful cross-service staging tests. This branch does not expose any HTTP route, change existing rental checkout, write to a database, modify the other team's repositories, or enable production/staging booking. Keep it as a draft until the gate is met.

The server-only Rust adapter implements the six provider operations using the current JogjaStay lodging provider and the supplied Wisata patch. The master YAML is missing: the observed wire format and fixtures are provisional, not Contract 0.2 certification.

- Hotel dates are checkout-exclusive and quantity is one. Ticket dates are single-day with quantity 1–20 (from the patch).
- Hotel needs name and phone; Wisata needs name and email. Only those required fields are sent, with affirmative consent.
- A fixed approved origin is required, with a separate token per partner. Staging Hotel cannot fall back to production; Wisata staging origin has not been provided.
- No requests are issued without INTEROP_CROSS_TEST_APPROVED=true plus HOTEL_DIRECT_BOOKING_ENABLED=true or WISATA_DIRECT_BOOKING_ENABLED=true. No flags are set in Wrangler configuration. Secret bindings HOTEL_INTEROP_TOKEN and WISATA_INTEROP_TOKEN must be provisioned only by authorized maintainers after the gate.
- Validate readiness, durable storage, provider/entity, offer period, stock, simulated prices, response identity and voucher. Reject redirects; classify unexpected results as unknown rather than retry blindly.
- The adapter accepts the caller's stable externalRef and idempotency key. Before activation, the caller must journal exact requests and IDs durably, implement recovery/compensation and explicitly choose UI behavior. This branch has no such checkout wiring or journal yet.

Remaining acceptance work after the team gate:
1. Obtain authoritative YAML, checker and scenarios. Reconcile this provisional adapter against them.
2. Confirm approved provider origins, bindings and scoped credentials. Do not use production for synthetic bookings.
3. Wire the adapter into the rental checkout with a durable, concurrency-safe journal, consent UI, explicit price selection and stable keys. Do not add endpoints outside the agreed contract. Reconcile UNKNOWN outcomes through status/replay; release only active holds; never auto-cancel a confirmed booking.
4. Exercise real cross-provider staging and browser flows, including retries, partial failure, expiry and stock. Only then enable and release the approved functionality.

Native fixtures in src/addon_interop.rs cover origin isolation, capabilities, date/consent/contact validation, response classification and mismatched hold/voucher identity. Existing PR CI retains frontend, contract, Worker build and disposable D1 regressions.

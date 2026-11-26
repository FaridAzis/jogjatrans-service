# Contract 0.2 — transport provider

Wire fields below come from PR_TRANSPORTASI.md and the supplied patch. Verification against interop-contract.yaml and the official staging checker is pending. Provider scope: `vehicle_rental`, one vehicle per hold, 15-minute hold, 5-minute signed offer, partner-owned idempotency and `externalRef` (1-64 chars `[A-Za-z0-9_-]`). Inventory is shared with legacy bookings, active holds and staff stock. Confirm is one atomic D1 batch; payment stays `unpaid` (pay at pickup). No cancellation after confirm. Customer name/phone are erased from `interop_holds` on confirm, release and expiry.

Reconciled against the first draft:

| Topic | Now |
|---|---|
| `POST holds` body | accepts `quantity` (only 1), `customer.email` (not stored), `notes`; unknown fields still `400 BAD_JSON` |
| Missing consent | `400 CONSENT_REQUIRED` |
| Bad or expired offer | `422 INVALID_OFFER` |
| Confirm after expiry / release | `409 HOLD_EXPIRED` / `409 HOLD_RELEASED` |
| `GET offers` | accepts `quantity` (legacy `units`), `limit`, `type`, `withDriver`; `regionId/lat/lng/radiusKm` are ignored (vehicles are not region-bound); response adds `generatedAt`, `period`, `remaining`, `location`, `attributes` |
| `voucher` | `{code, note}` plus legacy `bookingId`, `vehicleId`, `startDate`, `endDate`, `withDriver`, `totalPrice`, `paymentInstruction` |
| `capabilities` | adds `optionalCustomerFields`, `maxQuantity` |

Secrets (configure only in staging or the approved Cloudflare deployment): `INTEROP_PARTNER_HOTEL_TOKEN`, `INTEROP_PARTNER_WISATA_TOKEN`, `INTEROP_PARTNER_ITINERARY_TOKEN`, `INTEROP_OFFER_SIGNING_KEY` (>=32 chars). Never share token values in chat.

Existing holds retain their original request fingerprint when the optional fields are absent. An existing longer externalRef can replay only with the original partner, key and payload. New holds require 1–64 characters. Run `tools/interop-contract-check.mjs` (shared contract test) against staging before merging.

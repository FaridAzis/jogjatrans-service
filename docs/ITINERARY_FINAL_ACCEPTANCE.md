# Final acceptance — JogjaTrip, JogjaStay, JogjaTrans, Wisata

Audit 24 November 2026. This runbook defines tests; it is not a report of completed cross-provider transactions.

## I5 receiver contract

- Rental: `/?from=jogjatrans&vehicleId=BRIO&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&withDriver=false` (inclusive rental dates, 1–30 days).
- Hotel: `/?from=jogjastay&hotelId=H-...&checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD` (checkout exclusive).
- IDs above are illustrative. Fetch actual catalog and validate ID, dates, service/driver compatibility and stock. Ignore unsupported or malformed context; display a corrective message. Never trust price, token, booking ID, or PII from a URL. Prefill as an unconfirmed draft only; require explicit user confirmation. Do not overwrite an existing itinerary without consent or transfer an existing reservation. Keep the generic navigation usable.
- For Wisata, validate destination ID and visitDate on receiving the existing detail route; default date only when valid.
- JogjaTrip's inspected public source (`Sapexxx/jogjatrip-itinerary`) does not implement rental in its integrated flow yet. Its owner must add rental as an actual quote/booking item, server-side status lookup and reconciliation. Transport cannot be marked ready from a sender URL alone.

## Demo-only acceptance matrix

Use separate disposable databases or explicitly authorized demo instances for all providers. Never run transactional tests against production. Use synthetic contacts and redact provider tokens, credentials and customer fields from evidence.

| Case | Expected | Owner |
|---|---|---|
| I5 rental | Correct vehicle, dates, driver prefilled, zero writes | JogjaTrip + JogjaTrans |
| I5 hotel | Correct hotel/dates prefilled, room chosen by user, zero writes | JogjaTrip + JogjaStay |
| I5 wisata | Correct destination and valid visitDate selected, zero writes | Wisata + sender |
| Partner identity | Valid Hotel Bearer yields partner identity; absent/invalid rejected | JogjaTrip + JogjaStay |
| Quote stale | Rental sends expectedTotalPrice; PRICE_CHANGED returns 409 without booking; user approves new quote | JogjaTrip + JogjaTrans |
| Stock stale | FULL returns 409; no new booking | JogjaTrip + providers |
| Three-provider happy path | Each provider reference stored, no duplicate booking; rental recorded/contacted = PENDING until confirmed | All |
| Lost response | Persist exact request and unique stable idempotency key before POST; on timeout retain UNKNOWN; reconcile with same key, never a fresh key | JogjaTrip |
| Manual compensation | After definite package failure with recorded rental, set requiresManualAction, operator contacts authorized staff privately, staff cancels, GET token-protected status proves cancelled and stock released | JogjaTrip + JogjaTrans |
| Unknown outcome | No automatic compensation or new checkout until reconciled; preserve UNKNOWN | All |
| Hotel compensation | Authorized partner cancel, verify final status; respect cancellation policy | JogjaTrip + JogjaStay |

Hotel token and provider access tokens stay server-side. Rental has no partner cancellation endpoint by design. Do not claim a rollback until the provider confirms the status.

## Evidence

Record commit/worker version, demo environment, case ID, actual status, redacted request/response, and pass/fail/blocked separately. GitHub Actions local tests demonstrate provider behavior, not three-provider Saga success. A valid partner token and demo permission must be obtained through authorized owners; no secrets in repository or logs.

# FLAGS.md — PM preflight inventory (draft)

Baseline `71c582ba59b1eca3117aca45bd68d5ebec3328f0`. Contract 0.3 [PR #43](https://github.com/Sapexxx/jogjatrip-itinerary/pull/43) was merged on 30 November 2026; final contract head [`2b6e8f2`](https://github.com/Sapexxx/jogjatrip-itinerary/commit/2b6e8f2f830761bbcf41d06a920dc1f538a052c1). Merge is not authorization to activate. This records source-code defaults, not deployed settings. Authorized repository operator owns each flag; activation requires PM release gates and staging acceptance. No settings or credentials changed. New features default off; preserve legacy 0.2 operations.

| Flag or gate | Observed default | Proposed activation condition | Disable |
| --- | --- | --- | --- |
| `HOTEL_DIRECT_BOOKING_ENABLED` | Off unless exact true | Staging hotel and checkout tests pass | Set false after draining |
| `WISATA_DIRECT_BOOKING_ENABLED` | Off unless exact true | Staging wisata and checkout tests pass | Set false after draining |
| `INTEROP_SIMULATED_PAYMENT_ENABLED` | Off unless exact true | Provider checker and payment tests pass | Set false after draining |
| `RENTAL_ORIGIN_CHECKOUT_ENABLED` | Off unless exact true | Both peers, multiline checkout and recovery tested | Set false after draining |
| `INTEROP_STAGING_CHECKER_ENABLED` | Off unless exact true | Isolated staging D1 and authorized synthetic inventory only | Set false and revoke checker identities |
| `CATALOG_EVENT_SYNC_ENABLED` | Off unless exact true | Reader credentials and inbox/cursor tests | Set false |
| `BOOKING_EVENT_SCOPE / BOOKING_EVENT_HOTEL_TOKEN / BOOKING_EVENT_WISATA_TOKEN` | Off without valid scope and credentials; requires BOOKING_EVENT_SYNC_ENABLED | Staging scope, separate tokens, duplicate/cursor/backoff tests | Stop scheduler and remove outbound reader credentials |
| `BOOKING_EVENT_FEED_KEYS` | Off without reader credentials | Separate reader credentials and schema tests | Revoke dedicated reader credentials |

| `BOOKING_EVENT_SYNC_ENABLED` | Off unless exact true | Valid scope and separate reader credentials; cursor and backoff acceptance | Stop new pulls; preserve cursor |
| `BOOKING_EVENT_CANONICAL_ENABLED` | Off unless exact true | Approved mapping and complete transition/reader acceptance | Restore legacy projection; preserve outbox |
| `INTEROP_CANCEL_ENABLED` / `INTEROP_CANCEL_REFUND_PERCENT` | Off unless exact true; explicit integer policy 0–100 required | Approved policy, durable journal, GET/replay proof and consumer compatibility | Disable new cancellations; preserve GET/replay |
| `RENTAL_ORIGIN_CANCEL_ENABLED` | Off unless exact true | Paid-line identity, proof and settlement tests | Stop new cancellation requests after draining |
| `RENTAL_ORIGIN_RECOVERY_ENABLED` | Off unless exact true | Valid scope, scheduler and two-minute cadence / 30-minute escalation evidence | Drain/reconcile before disabling |
| `RENTAL_ORIGIN_REVIEW_RETRY_ENABLED` / `INTEROP_CORRELATION_ENABLED` | Review retry off unless both exact true | Stable IDs, consent and price change tests | Disable new retry attempts after draining |
| `INTEROP_LOG_ENABLED` / `INTEROP_LOG_READ_TOKEN` | Logging off unless exact true; separate staff read token required | Retention, redaction, pagination and access tests | Preserve required evidence; revoke read token if necessary |

## Pending

Reconcile with the approved canonical template. Explicit opt-in gates for booking sync and cancellation are implemented; verify scope, dependencies and rollback in staging. Test missing/false/true values, credential separation, and safe drain/reconciliation before activation. Never turn off recovery for outstanding transactions. Verify staging settings without printing secrets. Production remains unchanged. This inventory does not complete the PM flag implementation task.

## Release gate

Owner of each gate: repository/deployment operator; production activation requires owner and PM authorization. No production values changed. Keep 0.2 wire advertisement until all four consumers are compatible in production. Wrangler candidate config declares a two-minute cron; actual deployed schedule remains unverified. Staging evidence and approval are open.

## Scheduler candidate

Wrangler declares `*/2 * * * *` in this feature branch. No deployment has been performed. Booking-event sync and origin recovery remain independently opt-in and scope-gated. Verify isolated D1 bindings, scheduler invocation, cursor/backoff, recovery and actual lag in staging; existing production settings must not be changed until release gates pass. `bookingEvents` is advertised only with canonical projection explicitly enabled, separate valid reader credentials and readable canonical and legacy journals; contract advertisement remains 0.2.0.

## Optional isolated Wisata pairing

`INTEROP_STAGING_WISATA_PARTNER_TOKEN` is accepted only on the exact HTTPS staging Worker hostname with `BOOKING_EVENT_SCOPE=staging`; it maps to the existing `wisata` partner identity. No replacement of existing partner bindings. Must not equal any existing transaction, event, signing or monitor credential. Event and monitor reader validation also rejects this token. No new transaction or production flag is activated by the source change. The approved deployment must confirm the isolated D1 binding before installation. Runtime evidence is still pending.

- `RENTAL_ORIGIN_CANCEL_ENABLED`: an owned, terminal `REVIEW_REQUIRED` unpaid basket may now be abandoned atomically through `origin-cancel-all` without a numeric refund policy. No refund, no payment, no provider mutation; unknown holds, paid/processing orders or legacy journals are rejected. Existing paid cancellation still requires explicit approved policy. Keep disabled by default.

- Origin payment request requires `simulated_prepaid` for new and revised baskets; pickup methods remain valid for direct rental and exact historical replay only. The DB pickup snapshot and atomic payment guard are preserved. Production flags remain off.

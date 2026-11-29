# FLAGS.md — PM preflight inventory (draft)

Baseline `71c582ba59b1eca3117aca45bd68d5ebec3328f0`. Contract 0.3 [PR #43](https://github.com/Sapexxx/jogjatrip-itinerary/pull/43) remains unmerged. This records source-code defaults, not deployed settings. Authorized repository operator owns each flag; activation requires PM release gates and staging acceptance. No settings or credentials changed. New features default off; preserve legacy 0.2 operations.

| Flag or gate | Observed default | Proposed activation condition | Disable |
| --- | --- | --- | --- |
| `HOTEL_DIRECT_BOOKING_ENABLED` | Off unless exact true | Staging hotel and checkout tests pass | Set false after draining |
| `WISATA_DIRECT_BOOKING_ENABLED` | Off unless exact true | Staging wisata and checkout tests pass | Set false after draining |
| `INTEROP_SIMULATED_PAYMENT_ENABLED` | Off unless exact true | Provider checker and payment tests pass | Set false after draining |
| `RENTAL_ORIGIN_CHECKOUT_ENABLED` | Off unless exact true | Both peers, multiline checkout and recovery tested | Set false after draining |
| `INTEROP_STAGING_CHECKER_ENABLED` | Off unless exact true | Isolated staging D1 and authorized synthetic inventory only | Set false and revoke checker identities |
| `CATALOG_EVENT_SYNC_ENABLED` | Off unless exact true | Reader credentials and inbox/cursor tests | Set false |
| `BOOKING_EVENT_SCOPE / BOOKING_EVENT_HOTEL_TOKEN / BOOKING_EVENT_WISATA_TOKEN` | Off without valid scope and credentials; explicit booking-sync flag absent | Staging scope, separate tokens, duplicate/cursor/backoff tests | Stop scheduler and remove outbound reader credentials |
| `BOOKING_EVENT_FEED_KEYS` | Off without reader credentials | Separate reader credentials and schema tests | Revoke dedicated reader credentials |

## Pending

Reconcile with the approved canonical template. Add explicit opt-in gates for new booking-feed scheduling and cancellation where absent. Test missing/false/true values, credential separation, and safe drain/reconciliation before activation. Never turn off recovery for outstanding transactions. Verify staging settings without printing secrets. Production remains unchanged. This inventory does not complete the PM flag implementation task.

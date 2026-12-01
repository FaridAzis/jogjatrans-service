# PM030 real acceptance matrix — staging only

Updated 2026-12-01 12:55 WIB. Evidence ledger, not release authorization. Production remains NO-GO.

## Independently verified provider prerequisites

| Proof | Stay | Trans | Wisata |
|---|---|---|---|
| Last-unit 30-way hold race and recovery | [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + closure](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + recovery](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46455359500) |
| Direct vs partner last unit | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46457105052) | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46571858041) | [PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Simulated payment and cancellation | [35/35 PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46572681058) | [24/24 PASS HTTPS — checker-only 50% fixture](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46585623328); actual refund percent still unapproved/unconfigured | [33/33 batch PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Canonical event reception | [PASS recovered, 8 canonical Trans and 20 legacy Wisata events](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46583796090) | [25 canonical Stay events and 123 legacy Wisata events](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46575988063); overall run failed, no complete acceptance | [19/19 PASS, 11 journal events](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46573456960); two loopback readers only |

Latest dedicated Wisata Vercel alias verified READY: dpl_8kBgbQvtDdNtUD3AJYCMjNudVgU6, candidate 89d7bb7, sin1. New deployment runtime request-path counts include booking-events; this does not prove authenticated success or mutation acceptance.
Worker recovery [46578405327](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46578405327) failed on Stay receiver, but Trans recorded 10 successful pulls and both restored. Superseded diagnostic 46582063054 cancelled before protected execution. Focused diagnostic 46582227905 completed with FETCH_FAILURE and restoration; corrected candidate d6c4834 proved real recovery in 46583796090. Corrected Stay source 842bf04 passed all four CI runs; Trans 151074b1 passed both CI runs; Wisata 583df29 passed all five CI runs.

## Completed local rehearsal (not official acceptance)

[46581077509](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46581077509): three actual origin implementations, disposable local DBs, four selected add-on lines (two per peer), single simulated payment, exact allocation, vouchers, stock and replay: all 3 PASS. Do not repeat this same rehearsal absent a material change. Current Wisata deployment 89d7bb7 precedes the test-only commit 583df29.

## Official real E1–E6 × four origin acceptance

| Origin | Scenario | Status | Evidence |
|---|---|---|---|
| STY | E1 primary + two lines per peer, one checkout, vouchers/allocation | PENDING_NOT_RUN | — |
| STY | E2 sold-out hold and new consent | PENDING_NOT_RUN | — |
| STY | E3 any price change requires explicit consent | PENDING_NOT_RUN | — |
| STY | E4 payment failure releases holds | PENDING_NOT_RUN | — |
| STY | E5 partial refund by actual provider policy | PENDING_NOT_RUN | — |
| STY | E6 peer outage/unknown confirmation, reconcile without duplicate | PENDING_NOT_RUN | — |
| TRN | E1 primary + two lines per peer, one checkout, vouchers/allocation | PENDING_NOT_RUN | — |
| TRN | E2 sold-out hold and new consent | PENDING_NOT_RUN | — |
| TRN | E3 any price change requires explicit consent | PENDING_NOT_RUN | — |
| TRN | E4 payment failure releases holds | PENDING_NOT_RUN | — |
| TRN | E5 partial refund by actual provider policy | PENDING_NOT_RUN | — |
| TRN | E6 peer outage/unknown confirmation, reconcile without duplicate | PENDING_NOT_RUN | — |
| WIS | E1 primary + two lines per peer, one checkout, vouchers/allocation | PENDING_NOT_RUN | — |
| WIS | E2 sold-out hold and new consent | PENDING_NOT_RUN | — |
| WIS | E3 any price change requires explicit consent | PENDING_NOT_RUN | — |
| WIS | E4 payment failure releases holds | PENDING_NOT_RUN | — |
| WIS | E5 partial refund by actual provider policy | PENDING_NOT_RUN | — |
| WIS | E6 peer outage/unknown confirmation, reconcile without duplicate | PENDING_NOT_RUN | — |
| TRP | E1 primary + two lines per peer, one checkout, vouchers/allocation | PENDING_NOT_RUN | — |
| TRP | E2 sold-out hold and new consent | PENDING_NOT_RUN | — |
| TRP | E3 any price change requires explicit consent | PENDING_NOT_RUN | — |
| TRP | E4 payment failure releases holds | PENDING_NOT_RUN | — |
| TRP | E5 partial refund by actual provider policy | PENDING_NOT_RUN | — |
| TRP | E6 peer outage/unknown confirmation, reconcile without duplicate | PENDING_NOT_RUN | — |

## Independence and release

| Gate | Status |
|---|---|
| STY E1_TRIP_OFF | PENDING_NOT_RUN |
| TRN E1_TRIP_OFF | PENDING_NOT_RUN |
| WIS E1_TRIP_OFF | PENDING_NOT_RUN |
| Four-system monitoring 24h and lag p95 | PENDING |
| Production read-only checks and owner/PM approval | PENDING |

Each real case needs an actual staging origin, synthetic test inventory, ISO timestamp, unique origin-prefixed correlation ID, screenshot and log URL, allocation/payment/voucher and stock evidence as applicable. Internal fixture rehearsal is not a real acceptance case.
JogjaTrip source PR #63/#64 merged; 24 real cases deferred, 3 independence pending, I6 blocked. Reference: https://github.com/Sapexxx/jogjatrip-itinerary/blob/4789381b35e7bac8a6d29ad46b1fd006d0697d79/docs/PHASE11_PROVIDER_ACCEPTANCE_I6.md

Do not promote production, merge provider PRs or bypass release flags on the basis of this ledger. Keep history and reconcile exact synthetic records.

## Remaining combined execution gates

1. DONE for Stay/Trans receiver path: 46583796090 PASS, restored; no repeat. Canonical Wisata HTTPS sender/receiver and 24-hour monitoring still open.
2. Require known approved numeric Trans cancellation policy (do not invent one), actual candidate provider readiness and scoped credentials; distinguish missing policy from failed implementation. Activate only isolated staging flags under one reviewed deployment/rollback plan.
3. Batch the three origin HTTPS suites E1–E6 and independence with scoped synthetic inventory and cleanup; Trip's 6 real cases need its staging operator and credentials. A provider-only/API run does not replace required browser screenshots or the full origin journey.
4. Record actual 24-hour monitoring as a separate release gate, not an implementation blocker. No final release until evidence and approvals are complete.

- 46582227905 completed DIAGNOSED_FAILURE (FETCH_FAILURE both Stay peers), restored=true. Documented Cloudflare redirect compatibility mismatch addressed in Stay d6c4834e7584e61772a32c8f6cf5fabea25a718b; actual recovery and HTTPS preflight passed in 46583796090. E1 local success retained, no official case upgraded.

- 46583796090: PASS 6/6 actual Stay receiver recovery, all transaction counts unchanged, both Workers restored. Stay b474d6f4-9a96-414f-a1f7-2728fd1360bf; Trans 2470e7f9-929d-4b81-8be7-00cc267f52a8. Wisata legacy backlog not fully drained. HTTPS readiness/auth 7/7 PASS. Browser 46584538793 3/3 PASS public desktop/mobile screenshots, no writes. Formal E1–E6 not run.
- Next: checker-only synthetic 50% refund test build 2c13b92115f6990067d3d1b51bccc183699a336b on isolated Trans staging, no global payment/cancel/refund policy enabled, restore exact reviewed original candidate. Not business policy or final acceptance; no production change.

## Trans HTTPS payment/refund proof — complete fixture test

[46585623328](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46585623328), job 142430731438, completed 2026-12-01 12:53 WIB: 24/24 PASS_FIXTURE_ONLY; isolated temporary build 2c13b92115f6990067d3d1b51bccc183699a336b. Exact amount, cross-partner isolation, idempotent confirm/cancel, 50% simulated refund, legacy unpaid zero refund, receipt/journal reconciliation, stock restoration. Two scoped synthetic terminal audit bookings, one receipt and two cancellation journals retained. Temporary credentials revoked and reviewed original candidate restored; active version 9e5fdd8e-60b1-46a6-bb2f-f935282847a3. Stay closed version b474d6f4-9a96-414f-a1f7-2728fd1360bf unchanged. Actual policy not approved and not enabled. Never merge the ops/pm030-trans-paid-fixture branch.

## Final acceptance prerequisites still blocking official PASS

- Require provider owner's actual rental cancellation percentage, not a fixture value; then apply only to the approved isolated staging deployment. Do not enable global simulated paid checkout without verifiable cancellation/compensation.
- Wisata staging Vercel alias currently READY, dedicated Turso staging, canonical/sync/payment-cancel/add-on gates remain closed; actual inbound/outbound canonical event test and deployed-origin transaction acceptance remain open. No secret values retrieved.
- All 24 official E1–E6 cells and three independence checks remain PENDING_NOT_RUN. Three-origin four-line local rehearsal passed and public desktop/mobile screenshots exist, but neither is formal HTTPS transaction acceptance.
- Prepare one coordinated paid acceptance activation and cleanup window after required policy and deployment credentials are valid; no concurrent flag changes. 24-hour monitoring and PM/owner release gate separate. Production NO-GO.

## 1 December 2026 12:58 WIB — canonical Wisata HTTPS read-only test

Next coordinated staging-only sender test: enable Wisata canonical feed (all transaction, recovery and sync gates stay OFF) using its dedicated Vercel project. Verify the exact 11 canonical events for already proven fixture IDs 66–69 through existing independent reader credentials into both actual Worker inboxes. Restore both Worker configurations; restore Wisata alias and canonical flag after test. No new orders, no invented Trans policy. The receiver direction into Wisata and real E1–E6 remain separate gates.

## 1 December 2026 13:11 WIB — canonical sender passed

46587256377 10/10 PASS, both actual scheduled Worker inboxes received all 11 exact Wisata canonical fixture events, payloads identical, no transaction count change, no failures, restored. Stay 1539f978-dc1c-4c08-a419-5347fa4f646f; Trans d20da489-8740-463e-9ff7-5fcb22117ca7. Wisata canonical sender flag returned false and alias verified restored to dpl_8kBgbQvtDdNtUD3AJYCMjNudVgU6. Next isolated on-demand receiver window uses the existing fixture 66 and fresh synthetic unpaid account/ticket, no paid or basket activation, no new Worker cron, verify canonical cursor and cleanup. Real E1–E6 and approved Trans business refund policy still pending.

## 1 December 2026 14:06 WIB — Wisata receiver failure, safely closed

46588788326 failed on first on-demand Hotel pull: cursor 0, fresh failed state; no root cause yet. Exact synthetic ticket cancelled and inventory restored; both source Workers restored to Stay 200e03ce-64b2-40b1-bbaf-b5e85ed65000 and Trans 3e4d4bd3-d4e9-47ee-ac29-b668fdaf7b58. Vercel rollback request to older version hit Hobby plan limit; fresh closed deployment dpl_3CvfpqiFFmNzXn2TYKPysUzAjFHn READY and alias verified. No payment, no checkout mutation, no production. Candidate 6d6fe407c32d90e396c6b562346159b8cd9c519d adds staging-only allowlisted diagnostic logging. Next focused run observes both peers even when one fails and restores exact Worker flags. Do not assert root cause before actual diagnostic evidence. Paid E1–E6 remain blocked by actual refund policy and release acceptance prerequisites.

## 1 December 2026 14:29 WIB — two HTTP 403s and candidate remediation

46595956106 failed on both actual Wisata HTTP receiver requests; Vercel allowlisted diagnostics `peer=hotel stage=SYNC code=HTTP_403` and `peer=transport stage=SYNC code=HTTP_403` confirm upstream denial, not DB failure. Unpaid fixture cleaned, both source Workers restored (Stay 004ab712-d2dd-4d2a-b668-55e5bfb14be6; Trans 70a606cc-5051-48f4-b4eb-86e021e842af). Wisata alias verified closed at dpl_3CvfpqiFFmNzXn2TYKPysUzAjFHn; flags off. Candidate ac67fe718a93f774728b0d0bd6f91d2824fd5973 explicitly identifies service using the existing WisataJogja User-Agent for event/add-on requests, preserves tokens and denies redirects. Four CI workflows passed (46597454600, 46597454637, 46597454627, 46597454623). HTTP 403 root mechanism not yet proven; retest only this material change. Official E1–E6 not run; policy gate unchanged.

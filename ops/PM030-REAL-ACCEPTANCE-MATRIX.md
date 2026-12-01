# PM030 real acceptance matrix — staging only

Updated 2026-12-01 12:44 WIB. Evidence ledger, not release authorization. Production remains NO-GO.

## Independently verified provider prerequisites

| Proof | Stay | Trans | Wisata |
|---|---|---|---|
| Last-unit 30-way hold race and recovery | [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + closure](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + recovery](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46455359500) |
| Direct vs partner last unit | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46457105052) | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46571858041) | [PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Simulated payment and cancellation | [35/35 PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46572681058) | BLOCKED: refund percent not configured; no invented policy | [33/33 batch PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Canonical event reception | [PASS recovered, 8 canonical Trans and 20 legacy Wisata events](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46583796090) | [25 canonical Stay events and 123 legacy Wisata events](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46575988063); overall run failed, no complete acceptance | [19/19 PASS, 11 journal events](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46573456960); two loopback readers only |

Latest dedicated Wisata Vercel alias verified READY: dpl_8kBgbQvtDdNtUD3AJYCMjNudVgU6, candidate 89d7bb7, sin1. New deployment runtime request-path counts include booking-events; this does not prove authenticated success or mutation acceptance.
Worker recovery [46578405327](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46578405327) failed on Stay receiver, but Trans recorded 10 successful pulls and both restored. Superseded diagnostic 46582063054 cancelled before protected execution. Current owner-approved focused diagnostic 46582227905 running; do not run concurrent Worker mutations. Corrected Stay source 842bf04 passed all four CI runs; Trans 151074b1 passed both CI runs; Wisata 583df29 passed all five CI runs.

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

1. Finish focused diagnostic and verify restoration. No broad scheduler rerun until specific failure category is resolved.
2. Require known approved numeric Trans cancellation policy (do not invent one), actual candidate provider readiness and scoped credentials; distinguish missing policy from failed implementation. Activate only isolated staging flags under one reviewed deployment/rollback plan.
3. Batch the three origin HTTPS suites E1–E6 and independence with scoped synthetic inventory and cleanup; Trip's 6 real cases need its staging operator and credentials. A provider-only/API run does not replace required browser screenshots or the full origin journey.
4. Record actual 24-hour monitoring as a separate release gate, not an implementation blocker. No final release until evidence and approvals are complete.

- 46582227905 completed DIAGNOSED_FAILURE (FETCH_FAILURE both Stay peers), restored=true. Documented Cloudflare redirect compatibility mismatch addressed in Stay d6c4834e7584e61772a32c8f6cf5fabea25a718b; actual recovery and HTTPS preflight pending. E1 local success retained, no official case upgraded.

- 46583796090: PASS 6/6 actual Stay receiver recovery, all transaction counts unchanged, both Workers restored. Stay b474d6f4-9a96-414f-a1f7-2728fd1360bf; Trans 2470e7f9-929d-4b81-8be7-00cc267f52a8. Wisata legacy backlog not fully drained. HTTPS readiness/auth 7/7 PASS. Browser 46584538793 3/3 PASS public desktop/mobile screenshots, no writes. Formal E1–E6 not run.
- Next: checker-only synthetic 50% refund test build 2c13b92115f6990067d3d1b51bccc183699a336b on isolated Trans staging, no global payment/cancel/refund policy enabled, restore exact reviewed original candidate. Not business policy or final acceptance; no production change.

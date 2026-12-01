# PM030 real acceptance matrix — staging only

Updated 2026-12-01 11:53 WIB. Evidence ledger, not release authorization. Production remains NO-GO.

## Independently verified provider prerequisites

| Proof | Stay | Trans | Wisata |
|---|---|---|---|
| Last-unit 30-way hold race and recovery | [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + closure](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + recovery](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46455359500) |
| Direct vs partner last unit | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46457105052) | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46571858041) | [PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Simulated payment and cancellation | [35/35 PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46572681058) | BLOCKED: refund percent not configured; no invented policy | [33/33 batch PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Canonical event reception | recovery in progress | [25 canonical Stay events and 123 legacy Wisata events](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46575988063); overall run failed, no complete acceptance | [19/19 PASS, 11 journal events](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46573456960); two loopback readers only |

Latest dedicated Wisata Vercel alias verified READY: dpl_8kBgbQvtDdNtUD3AJYCMjNudVgU6, candidate 89d7bb7, sin1. New deployment runtime request-path counts include booking-events; this does not prove authenticated success or mutation acceptance.
Worker recovery [46578405327](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46578405327) in progress at snapshot. No concurrent Worker mutation while it runs.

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

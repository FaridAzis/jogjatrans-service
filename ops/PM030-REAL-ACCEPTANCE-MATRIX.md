# PM030 real acceptance matrix — staging only

Updated 2026-12-01 after run 46611421153. Evidence ledger, not release authorization. Production remains NO-GO.

## Independently verified provider prerequisites

| Proof | Stay | Trans | Wisata |
|---|---|---|---|
| Last-unit 30-way hold race and recovery | [PASS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + closure](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46448762839) | [PASS + recovery](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46455359500) |
| Direct vs partner last unit | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46457105052) | [PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46571858041) | [PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Simulated payment and cancellation | [35/35 PASS HTTPS](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46572681058) | [24/24 PASS HTTPS — checker-only 50% fixture](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46585623328); actual refund percent still unapproved/unconfigured | [33/33 batch PASS Turso loopback](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46570516019) |
| Canonical event reception | [PASS canonical from Trans and Wisata](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46587256377) | [PASS canonical from Stay and Wisata](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46587256377) | [PASS actual HTTPS on-demand from both](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46598834334) |

Latest dedicated Wisata Vercel alias verified READY: dpl_7JNjcJpDhmy5UtR36jK2j4mUCFku, candidate ac67fe7, temporary gates closed.
Worker recovery [46578405327](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46578405327) failed on Stay receiver, but Trans recorded 10 successful pulls and both restored. Superseded diagnostic 46582063054 cancelled before protected execution. Focused diagnostic 46582227905 completed with FETCH_FAILURE and restoration; corrected candidate d6c4834 proved real recovery in 46583796090. Corrected Stay source 842bf04 passed all four CI runs; Trans 151074b1 passed both CI runs; Wisata 583df29 passed all five CI runs.

## Completed local rehearsal (not official acceptance)

[46581077509](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46581077509): three actual origin implementations, disposable local DBs, four selected add-on lines (two per peer), single simulated payment, exact allocation, vouchers, stock and replay: all 3 PASS. Do not repeat this same rehearsal absent a material change. Current Wisata deployment 89d7bb7 precedes the test-only commit 583df29.

## Official real E1–E6 × four origin acceptance

| Origin | Scenario | Status | Evidence |
|---|---|---|---|
| STY | E1 primary + two lines per peer, one checkout, vouchers/allocation | PENDING_NOT_RUN | — |
| STY | E2 sold-out hold and new consent | PASS_API_BROWSER_RECEIPTS | [46608608792](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46608608792), 15/15, actual competing ticket, revised consent, payment/refund, D1 and receipt screenshots |
| STY | E3 any price change requires explicit consent | PASS_API_ONLY | [46605608885](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46605608885), [46606581432](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46606581432): +1 IDR, explicit review consent, safe unpaid abandon, journal and stock |
| STY | E4 payment failure releases holds | PASS_API_ONLY | [46609319097](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46609319097), 9/9, isolated D1 payment failpoint, released actual ticket hold, no charge, replay, both stocks, trigger removed |
| STY | E5 partial refund by actual provider policy | PASS_API_ONLY | [46606581432](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46606581432): 755000 refund, exact existing paid order, replay and durable journals |
| STY | E6 peer outage/unknown confirmation, reconcile without duplicate | PASS_CONTROLLED_RESPONSE_LOSS_PARTIAL | [46611421153](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46611421153), 11/11, two real Wisata lines, one response discarded, GET recovery, same payment, full refund; independent peer outage and scheduler proof pending |
| TRN | E1 primary + two lines per peer, one checkout, vouchers/allocation | PENDING_NOT_RUN | — |
| TRN | E2 sold-out hold and new consent | PASS_API_ONLY | [46646515627](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46646515627), exact sold-out hotel, consent rejection, explicit unpaid abandonment, journal and stocks restored; paid revised checkout not exercised |
| TRN | E3 any price change requires explicit consent | PASS_API_SCOPED_STALE_QUOTE | [46651551527](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527): exact consumer quote +1, actual hotel hold, price mismatch, renewed consent required, release, unpaid cancellation, cache restored |
| TRN | E4 payment failure releases holds | PASS_API_ATOMIC_ROLLBACK | [46651551527](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527): exact D1 trigger, actual hotel HOLD released, no payment, replay, trigger removed, both stocks restored |
| TRN | E5 partial refund by actual provider policy | PENDING_NOT_RUN | — |
| TRN | E6 peer outage/unknown confirmation, reconcile without duplicate | PENDING_NOT_RUN | — |
| WIS | E1 primary + two lines per peer, one checkout, vouchers/allocation | PENDING_NOT_RUN | — |
| WIS | E2 sold-out hold and new consent | PASS_API_ONLY | [46637771567](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46637771567): actual R0802 last-unit competition, Rp4,010,000 revised to Rp10,000 with explicit consent, refund and stock restored |
| WIS | E3 any price change requires explicit consent | PASS_API_ONLY | [46600694590](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46600694590): +1 IDR, released, declined, stock restored; browser/event evidence pending |
| WIS | E4 payment failure releases holds | PASS_API_ONLY | [46636845466](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46636845466): actual rollback, one hotel HOLD released, no charge, stock restored |
| WIS | E5 partial refund by actual provider policy | PASS_API_ONLY | [46600694590](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46600694590): 755000 refund, voucher/journal/replay/stock; browser/event evidence pending |
| WIS | E6 peer outage/unknown confirmation, reconcile without duplicate | PASS_CONTROLLED_RESPONSE_LOSS_PARTIAL | [46636845466](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46636845466): two actual Stay holds, one discarded confirmation, GET reconcile, full Rp5,510,000 refund, stock restored; independent outage/scheduler evidence pending |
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

1. DONE: all six canonical provider directions verified across 46583796090, 46587256377 and 46598834334. Do not repeat historical backlog tests. Four-system live monitoring 24h remains open.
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
- Wisata staging Vercel alias currently READY, dedicated Turso staging, canonical/sync/payment-cancel/add-on gates remain closed; actual inbound/outbound canonical event tests passed; deployed-origin transaction acceptance remains open. No secret values retrieved.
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

## 1 December 2026 14:34 WIB — final provider canonical direction passed

[46598834334](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46598834334) SUCCESS, 4 window checks + 6 receiver checks. Source upper cursors hotel 1000000000025 and transport 1000000000015; both initially 0, both reached exact target, fresh sync state current. HTTP service identity fix ac67fe7 demonstrated successful actual ingress, replacing both prior HTTP 403 failures. One synthetic unpaid ticket expired/cancelled and quota restored, no paid basket, Worker transaction counts unchanged, restored Stay 5778c06a-5b73-40fa-95cc-fb0405c46de4 and Trans ebe04fb6-7687-4dd4-a4df-e91e7daf9c64. Wisata closed deployment dpl_EaKtBdGFTA2bz8Hudp1etMRMCvUY exact ac67fe7 alias READY. All six provider directions demonstrated; no proof of continuous 24h lag or new E1–E6 cases. Trip main cec9e52e69fdb5f66595da489fa54af7fb66f392 still records 24 real DEFERRED, independence 3 PENDING, 24h PENDING and I6 BLOCKED. Stop repeating provider prerequisite tests. Next execute real origin acceptance only once actual Trans refund policy is supplied and exact staging activation/cleanup plan is verified; do not silently substitute fixture 50% for approved business policy.

## Prepared next real origin tests (no Trans policy assumption)

WIS E3 + E5 hotel-only real HTTPS API package: use known dedicated ticket fixture 66, a unique synthetic account, published Stay/Wisata refund policy only; no Trans paid flag, no invented percentage. Check one-rupiah price change, release, rejected consent, replay, exact partial refund and reversed settlement, stock restoration, D1 journal. Keep cancellation gates available if cleanup uncertain. Browser/event evidence still required for official acceptance. Do not approve until isolated Wisata ADDON_ENABLED and BASKET_CANCEL_ENABLED exact candidate are READY. No production change.

## 1 December 2026 15:04 WIB — WIS E3/E5 actual API evidence

46600694590 SUCCESS, 4 window + 9 API checks, PASS_API_ONLY. Hotel-only partner line. E3 WJ-37OJHU29 +1 IDR stale price, released, unpaid, replay, primary and peer stock restored. E5 WJ-T0E1YA4O, total IDR 1510000, refund 755000 (hotel 750000 and ticket 5000), exact D1 receipt/cancellation journal, cancellation replay, both stocks restored. Trans unchanged; no invented policy. Stay closed version f031c0e1-f5bf-4b9a-8614-0f0e37dd0765; Trans ebe04fb6-7687-4dd4-a4df-e91e7daf9c64. Wisata alias restored to closed exact ac67fe7 dpl_EaKtBdGFTA2bz8Hudp1etMRMCvUY, ADDON_ENABLED and BASKET_CANCEL_ENABLED false. Remaining browser/new event proof required for official case PASS. Next Stay origin price rejection review exposed native primary cancellation guard blocking even fully released unpaid basket; new candidate 04ef6d544fbd9f402de7086eaf977f03fad69575 adds atomic safe-abandon guard and regression checks. Do not deploy before green CI. Do not enable paid Trans without explicit approved policy. Official acceptance 0/24 complete, two API-only cases, 22 not fully executed. No production changes.

## Next batch — STY E3/E5

Stay candidate 04ef6d5 passed all four exact CI runs 46604182008, 46604182020, 46604175093, 46604175067. Scoped Stay-origin HTTPS E3 and E5 using Wisata fixture 66 and known staging room R0801, review retry consent, safe unpaid abandon, one simulated payment, 50% date-based partial refund, durable origin journals, exact inventory restoration; no Trans paid policy. Wisata cancellation only must be enabled on exact isolated ac67fe7 deployment before execution; no other Wisata gates. Protected runner deploys exact Stay candidate and restores transaction gates after cleanup, preserving audit. No official PASS until required browser and event evidence. Do not repeat WIS E3/E5 API tests.

## 1 December 2026 15:21 WIB — Stay E3 passed, E5 recovery required

46605608885 failed at E5 cancellation; E3 +1 IDR, release, explicit review consent, unpaid primary cancellation and both inventory restoration all passed. E5 actual paid basket ID HB-4A40B4A74CFFE912 total 1510000, voucher verified, but Wisata alias was still on closed deployment dpl_EaKtBdGFTA2bz8Hudp1etMRMCvUY despite cancellation-enabled candidate READY. This is an orchestration error; actual cancellation outcome remains to be reconciled. Promoted exact isolated dpl_46pcbVpx45XUTHeMB16M1TGRDF51 and verified canonical staging alias, cancellation flag true. Stay retained exact temporary version 3604c979-fe7a-4c83-a992-ad9ce4ceb891 for recovery. Trans unchanged. Recovery workflow targets ONLY existing E5, validates prior artifact, exact D1 rows, same origin cancellation/replay, refund 755000, both inventory and journal proof, then closes origin flags. Do not create new transactions or rerun E3. Keep cancellation available until cleanup verified. After terminal verified recovery close Wisata INTEROP_CANCEL_ENABLED and restore closed alias. No production changes.

## 1 December 2026 15:27 WIB — Stay E5 recovered

46606581432 SUCCESS 5/5 PASS_API_ONLY; exact existing E5 HB-4A40B4A74CFFE912 cancelled, partial refund 755000 (750000 room, 5000 ticket), allocation pending 0, both origin cancellation journals done, both stocks restored, E3 terminal verified; no new orders or receipts. Stay closed version 3b2a695d-1fb8-4b1b-aa9f-5fecff503b50 candidate 04ef6d5. Trans unchanged ebe04fb6-7687-4dd4-a4df-e91e7daf9c64. Four API-only cells (STY/WIS E3/E5); official complete 0/24, browser/event proof still pending. Wisata cancellation flag reset false; rollback to older closed deployment rejected by Hobby plan 402; fresh closed candidate dpl_EswBsnPNw8ENiA1sKUa2a7A6Wii9 triggered. Verify canonical alias exact READY before any further work. No plan upgrade or production change. Future windows must assert actual authenticated cancellation capability before creating paid orders; READY alone does not establish active alias. No repeat of successful E3/E5.

## 1 December 2026 15:33 WIB — browser receipt evidence and next E2

46607899965 SUCCESS 2/2: exact existing STY E3/E5 desktop/mobile receipts, no mutations. E5 recovery button remains visible on terminal cancelled receipt (UI cleanup issue; not a new payment). Four API-only cells remain, browser receipts for two; no full browser journey or event proof yet. Closed Wisata alias exact dpl_EswBsnPNw8ENiA1sKUa2a7A6Wii9 READY, all temporary gates false. Next batch STY E2 actual sold-out via exact fixture66, owned competing unpaid ticket, explicit revised consent removes unavailable line, revised primary-only payment and full refund, D1 review-history journal, screenshots and exact cleanup. No Trans paid policy, no repeating E3/E5. Only closed Wisata provider needed: no paid peer line expected; preserve cancellation gates if unexpected paid or uncertain outcome. Protected Stay deployment uses existing green 04ef6d5 and closed version 3b2a695d. Full acceptance and 24h still pending.

## 1 December 2026 15:40 WIB — Stay E2 passed

46608608792 SUCCESS 15/15, PASS_API_BROWSER_RECEIPTS. Exact last-unit competing unpaid ticket WJ-8ROGRVDG; Stay HB-E3E8A1D160E21DDE; NOT_AVAILABLE distinguished from outage, unpaid until explicit revised consent, unavailable ticket excluded, room-only 1500000 payment and full refund, same replay, D1 archived rejected line and exact journal, both inventories restored, Trans unchanged. Stay closed version 2f3e7d29-1fbe-4a1e-960e-ad495e289c14. Five real API cells, three with browser receipt evidence, not official full acceptance. Wisata alias dpl_EswBsnPNw8ENiA1sKUa2a7A6Wii9 exact READY with temporary gates off. Next E4 scoped atomic-payment failure via temporary D1 trigger for one synthetic primary, actual peer hold release, no Trans paid policy, remove only generated trigger. No repeat of E2/E3/E5. No production changes.

## 1 December 2026 15:46 WIB — STY E4 passed

46609319097 SUCCESS, 9/9 PASS_API_ONLY. Exact synthetic HB-0F6BC27E188EE3E7, 2027-02-14, room 1500000, ticket 10000. Scoped D1 trigger rejected atomic payment transition after actual partner hold; RELEASED, unpaid, zero simulated charge, identical replay; both stocks restored, generated trigger removed, cleanup true. Stay closed 8d6c8ce0-482b-49ed-9bbb-6521a1628357; Trans unchanged ebe04fb6-7687-4dd4-a4df-e91e7daf9c64. Six API-level cells, three have browser receipt evidence; formal acceptance still pending. No repeat.

Next E6 controlled lost-response fixture candidate Stay 6ab30b82f56e7a5190097576a2d1ab56750f9ae0. Explicit staging scope, hostname, flag, exact synthetic booking ID, owned email/name, Wisata resource 66, first canonical line only. After actual successful confirm, simulate loss of response and immediate read, preserve UNKNOWN and reconcile by normal authenticated GET; second line should continue. No global provider outage or production failpoint. This is a controlled response-loss scenario, not proof of an actual outage or independent second provider. Hide terminal receipt recovery button. Candidate CI required before any deployment. E1 and full cross-provider E6 still need actual Trans refund policy and four-system evidence.

## Next combined package — controlled E6 and E4 receipt

Stay candidate 6ab30b8 all four exact CI PASS. E6 tests two distinct dates for known isolated ticket fixture66, exact owned booking, one real confirmation response discarded by explicit scoped fixture, second real line completes, same request replay, ordinary GET reconciliation, two distinct vouchers and exact full refund. No global outage or Trans business refund policy. Do not count as full E6 independent-provider/30-minute SLA evidence. Protected preflight checks exact Vercel cancellation-enabled deployment dpl_AKtkS2V1oRMBxjz9Cb3VvpMzfjcC via API on canonical alias before any writes, before checkout and cancellation. Closed previous Stay 8d6c8ce0-482b-49ed-9bbb-6521a1628357 verified from E4 artifact. E4 existing receipt read-only browser job in same workflow, no new E4 transaction. After verified cleanup close Wisata cancellation gate and verify exact closed alias. No production changes.

## 1 December 2026 15:57 WIB — Stay E6 controlled response loss and E4 receipt passed

46611421153 SUCCESS, all three jobs. 11/11 controlled E6 response-loss checks: HB-38C45BD81A34610A, two date-distinct actual Wisata holds; UNKNOWN/pending_confirmation one line, second confirmed, pending 10000, same request replay, authenticated GET recovered both vouchers, exact 3020000 full refund, stock and journals restored. Stay closed version 9ace43b9-1aae-4184-8838-e02edcc81dd2, candidate 6ab30b8; Trans unchanged ebe04fb6-7687-4dd4-a4df-e91e7daf9c64. E4 browser receipt pass, no mutation. Wisata closure verified on dpl_7JNjcJpDhmy5UtR36jK2j4mUCFku. Six API-level cases plus one controlled partial E6; do not inflate to full E6 or official acceptance. Next candidate Wisata f2cfb7a153c0c607498a1c4ee6cc2d41dfbfa4c0 introduces narrowly scoped E4 rollback after primary write and E6 two-hotel response loss only for exact isolated Turso/hostname/runtime and explicitly configured synthetic run identity, default off. CI and protected combined execution required before deployment; no global outage. Plan WIS E2/E4/E6 together using approved Stay provider, no repeating WIS E3/E5. Actual Trans refund policy, independent peer E6, full E1 and Trip acceptance, browser journey/event evidence and 24h observation remain open. No production changes.

## 1 December 2026 — Wisata candidate CI and closed staging deployment verified

Candidate f2cfb7a153c0c607498a1c4ee6cc2d41dfbfa4c0: all four CI workflows SUCCESS (46612481006, 46612480975, 46612480978, 46612480963). Dedicated project jogjawisata-interop-staging: deployment dpl_32osyB4kLiga2assTC4C8sGHJJyX READY, exact commit verified through canonical staging alias. Existing staging flags remain closed; E4/E6 injection opt-in not enabled. No formal acceptance cells upgraded from deployment alone. E2/E4/E6 remain pending execution; retain previous E3/E5 proof. STY E6 remains controlled response loss only. No production release.

PM discussion reiterates all holds valid before payment; price-change consent with zero IDR tolerance; one simulated SR payment; no discounts or service fees; full allocation at each service's price; invoice/booking proof only upon component confirmation; cancellation/refund per provider policy. The mentioned 10 percent has no established policy meaning, so do not configure it as a universal or Trans refund percentage. Preserve contract wire compatibility when clarifying proof terminology in UI.

## 1 December 2026 — post-Astra receipt terminology checkpoint

Source-only UI terminology commits: Stay `c64d6d953f5461f4ef6e776db41fabd35505475e`, Trans `57451ab0839cc35bae79dd8134b7df7bf4c51118`, Wisata `5b4ff95dc9f16058cf6acdc1ef6c98c6b95e675a`. Compared against previous candidates: one commit per repository; customer-facing invoice/booking proof wording, preserved API voucher fields; Trans browser smoke expectation updated. Stay exact CI 46615807424, 46615807417, 46615797655, 46615797629 SUCCESS. Wisata exact CI 46615887297, 46615887302, 46615887289 SUCCESS, 46615887327 still running at check. Trans exact CI 46615841698 and 46615832407 still running at check. No new real acceptance case or deployment established by this check. Six API-level cases, one controlled partial E6, seventeen not run; official complete remains 0/24. Prior staging evidence is retained and must not be represented as a deployment of these newer UI commits.

Trans FLAGS.md still requires an explicit approved integer refund percentage. A general instruction to continue is not a documented numeric policy; do not enable paid rental cancellation on that basis or substitute the checker fixture. Execute independent unpaid/read-only and approved-policy cases where safe. Next priority remains Wisata E2/E4/E6 on the exact approved candidate with protected execution and cleanup; then remaining origin/browser/independence evidence and 24h monitoring. Production NO-GO.

## 1 December 2026 — additional PM visual failure evidence

Previous exact candidates Stay c64d6d9, Trans b558e4b and Wisata 897cce9 passed 10/10 CI workflow runs before test-only evidence changes. Trans de2ed486825d92b9afcaa90a302a30c583b8910d adds isolated unknown-confirmation, provider-unavailable and recovery browser assertions; runs 46621420052 and 46621409956 pending at verification. Wisata ca843d56bb921c329ab109544a06152b0f45c08d adds isolated browser sold-out, expired HOLD, price-change, catalog-refresh and before-refund captures. Tests run [46621524647](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46621524647) SUCCESS; [artifact 15473555757](https://github.com/FaridAzis/jogjawisata-service/actions/runs/46621524647/artifacts/15473555757) contains 12 PNGs (inspected). Contract run 46621524682 and legacy regression 46621524665 SUCCESS; remaining local-provider run 46621524617 pending at verification.

PM evidence supplements: actual sync failure [46595956106](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46595956106/artifacts/15462061223), recovery [46598834334](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46598834334/artifacts/15462942699), controlled confirmation recovery [46611421153](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46611421153/artifacts/15468891687), rollback [46609319097](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46609319097/artifacts/15467746366), Trans checker-only refund [46585623328](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46585623328/artifacts/15456398547). These are technical evidence artifacts, not browser screenshots. No new staging mutation, no formal acceptance upgrade, no approved numeric Trans policy or completed 24h observation. Six API-level cases and one controlled partial E6 remain recorded. Production NO-GO.

Subsequent verification: Wisata 46621524617 SUCCESS (all four exact candidate CI runs green). Trans 46621409956 SUCCESS; [artifact 15472229309](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46621409956/artifacts/15472229309) contains seven original browser PNGs (inspected), including UNKNOWN confirmation and failed/recovered reconciliation. Together the two artifacts contain 19 screenshots from isolated provider fixtures; no official acceptance upgrade. Trans 46621420052 SUCCESS.

## 1 December 2026 — final closed staging deployment

Final reviewed source package [46624849616](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46624849616) SUCCESS. Protected closed Stay/Trans deployment [46625398522](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46625398522) SUCCESS (2/2); exact candidates c64d6d9 and de2ed48, health and unchanged transaction counts verified by job, no migrations or transaction activation. Wisata dedicated staging project still served f2cfb7a before new protected deployment workflow commit b5b1683; ca843d5 has four green CI runs. Verified staging project marker, Turso hostname, staging-only peer URLs and closed flags by Vercel metadata without retrieving secret values. New workflow requires owner review and checks exact project, prior alias and closed gates again. Do not mark Wisata deployed until workflow and alias readiness evidence pass. No formal acceptance upgrade; Trans numeric policy, E1–E6, independence and 24h observation remain open. Production NO-GO.

## 1 December 2026 18:19 WIB — all three final candidates deployed closed

[46626730442 attempt 2](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46626730442/attempts/2) SUCCESS after owner updated the protected Vercel credential. [Artifact 15480543454](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46626730442/artifacts/15480543454) inspected: exact Wisata ca843d56bb921c329ab109544a06152b0f45c08d, 150 runtime files, deployment dpl_5yKqg74RRu9qYJph29WAg39Xsn5c READY, dedicated isolated staging alias, durable readiness and three HTTP 200 checks, transaction gates closed. Stay c64d6d9 version 31a5edc9-183b-4425-8c31-427a8f27786d, Trans de2ed48 version 8e507f79-4e90-49de-85b9-716373574034; [artifact 15473443612](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46625398522/artifacts/15473443612) inspected, exact health and unchanged counts. No production changes.

Prepared source-only WIS E4/E6 API assertion runner with one exact synthetic account per case, exact destination 66, hotel rooms R0801/R0802, payment rollback, replay, controlled response loss, recovery and full policy refund; self-test is not actual HTTPS acceptance. Requires separate approved window controller to verify exact isolated activation, real provider compensation and durable journal proof, and restore gates only after owned fixture cleanup. Do not execute it against the closed current deployment. E2 still requires exact competing inventory and review-consent scenario. No acceptance cell upgraded, no new mutation window opened. Production NO-GO.

## 1 December 2026 — Wisata E4 and controlled E6 actual staging

[46636845466](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46636845466) SUCCESS 2/2; inspected [artifact 15481499768](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46636845466/artifacts/15481499768). E4 WJ-JZ3X5UFX total Rp1,510,000, no charge, released hold, durable Stay journal absence and stocks restored. E6 WJ-BZOZADT6 Rp5,510,000 single simulated payment, two distinct Stay holds, recovery then full cancellation/refund, durable journal proof. Both cleaned, restored=true, Stay active closed version 42d53890-c789-4aa1-9592-e9c353f65257, Wisata alias dpl_3FEPGyNiUsvCs2Adr2JDTFfR2UjD, Trans closed and unchanged. Seven API-level cells, two controlled partial E6, 15 not run; official complete 0/24 (browser/event/log and signoff still required). Next protected window E2 Wisata, six synthetic unpaid direct hotel blockers on dedicated staging for exact R0802 date; revise consent and restore all; no Trans policy or production changes.

## 1 December 2026 — actual Wisata E2 passed

[46637771567](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46637771567) SUCCESS 2/2; [artifact 15483356525](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46637771567/artifacts/15483356525) inspected: WJ-P7PF6KS1, six actual unpaid competing direct hotel bookings, sold-out distinguished from outage, rejected Rp4,000,000 hotel line; explicit renewed consent before revised Rp10,000 ticket payment, full refund Rp10,000, all six blockers cancelled unpaid, restored stocks, durable Stay proof, Trans unchanged, restored=true. Stay closed 7128b15e-8660-475d-8005-0de94d19e747, Trans unchanged 8e507f79-4e90-49de-85b9-716373574034, Wisata closed dpl_FHJb2nfaEL1cEh5sX5prvkhEAhqj. Eight API-level cells and two controlled partial E6; fourteen not run; formal complete 0/24. WIS E2–E6 now have actual API or controlled partial proof.

Next Trans acceptance preflight identified source-level gap: current origin_cancel_all requires paid origin and configured numeric policy; staff cancellation rejects any existing origin basket. A REVIEW_REQUIRED unpaid basket cannot use either route to abandon safely. Do not open an actual Trans transaction window until an owner-authenticated, atomic unpaid cancellation path with terminal hold checks is tested; preserve history and no refund for unpaid. This is a source-level finding, not a new staging failure. Numeric paid policy still requires explicit owner decision; no fixture rate is business policy. Production NO-GO.

## 1 December 2026 — provider PR review readiness and Trans correction

Stay #28 and Wisata #8 changed from draft to ready-for-review after green candidate checks and review evidence comments; Trans #27 changed to ready-for-review after push CI 46639437157 SUCCESS at 5d78180, with PR CI 46639448411 still running. Review comments are not owner approvals. No merges. Trans source now supports atomic unpaid abandonment on terminal review basket with local D1/API/browser regression PASS; no paid policy assumption. Prepared protected Trans-only closed deployment gated on both exact CI runs; other providers remain unchanged. No new real acceptance cell upgraded; formal release remains NO-GO.

## 1 December 2026 19:02 WIB — Trans E2 failed; recovery required

Trans 5d78180 closed deployment 46640609732 SUCCESS, but actual E2 46641251773 failed with cleanup not verified. Artifact 15484414686: no recorded rental ID or blocker IDs; both temporary open versions remain active per artifact, restoration false. Root API assertion hidden by cleanup exception; do not claim root cause. Recovery must verify actual zero owned rows and unchanged transaction counts before closing exact isolated staging versions; no history deletion, no paid policy change. Do not run a new transaction window until recovery succeeds.

## 1 December 2026 19:12 WIB — recovery evidence

46642547863 failed at count guard: Trans rental_bookings 15 vs prior 14; all interop hold/payment/cancellation counts unchanged. Stay count guard passed. Original runner did not persist booking ID. Prepared exact fixture cleanup with original idempotency key, customer marker, dates and phone, unpaid and unlinked journal checks; atomic conditional cancellation (never delete), verify inventory and restore gates. No paid policy change. Underlying create-response failure still unverified; no E2 PASS.

## 1 December 2026 19:25 WIB — recovery verified, handoff and next gate

[46644182604](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46644182604) SUCCESS 2/2, [artifact 15486869008](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46644182604/artifacts/15486869008) inspected. Exact rental RT-49AB7709FE HONDA_BEAT Rp140,000 2027-03-16–17 cancelled unpaid; inventory released; no new hold/payment/refund; Stay unchanged; restored=true. Closed Stay d22e7a7a-0f4f-45d9-971b-d0be5fa83fe2 and Trans 25d8a2ae-cac8-4a3f-ad5b-76632941e434; Wisata unchanged dpl_FHJb2nfaEL1cEh5sX5prvkhEAhqj. Previous failure response cause unverified. Code inspection identifies consumer cross-test flag dependency; retry explicitly enables it only in isolated window, preflights hotel capability using already cancelled owned reservation, preserves redacted failure-stage data and cancels only unlinked exact unpaid direct rental on early failure. E2 remains pending until actual proof. Formal 0/24, API evidence eight plus two controlled partial.

## 1 December 2026 19:39 WIB — actual Trans E2 passed

[46646515627](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46646515627) SUCCESS 2/2, inspected [artifact 15487889979](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46646515627/artifacts/15487889979). RT-487FECF0D8 rental Rp140,000, rejected hotel Rp4,000,000, six competing unpaid bookings cancelled, explicit unpaid abandonment, durable journal proof, restored=true. Stay closed fd436a06-3a0d-4a2d-9e64-825cb6e60c1e, Trans closed 1a265c8b-b4ce-40b7-aa51-74666b6d9c72, Wisata unchanged. Nine API-level and two controlled partial, thirteen without passing actual evidence of 24. Formal 0/24. Prepared combined E3/E4 Trans window: scoped stale consumer quote +1 and exact D1 payment failure trigger, no paid policy, no production. Neither new case counted until actual execution. All three PRs verified open, non-draft, mergeable; no independent approval or merge.

## 1 December 2026 19:57 WIB — E3/E4 controller defect corrected

[46648788833](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46648788833) failed before transaction cases, artifact 15489258934 inspected: cases=[], restored=false, no openVersion recorded. Root cause in controller: wrote wrangler.pm030-trans-e34.jsonc but invoked wrangler with wrangler.pm030-trans-e2.jsonc (missing). Fixed single configFile variable shared by write and deploy, existence assertion, CI gate and redacted error category; skip redundant close redeploy if verified previous closed version still active. Retry requires exact prior E2 closed versions and staging owner approval. No new E3/E4 acceptance claim.

## 1 December 2026 20:03 WIB — E3/E4 Trans actual PASS

[46651551527](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527) SUCCESS 2/2, [artifact 15489919358](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527/artifacts/15489919358) inspected. E3 RT-7F47E24ED1, hold LH-9c091162-5434-409b-af2f-fc0460687f10, scoped stale cached quote Rp4,000,001 vs actual Rp4,000,000, consent rejection, replay, cache restored, stocks restored. E4 RT-CC6A29BE55, hold LH-0bcab527-fb05-47d8-9e77-ef228f07a862, exact payment failure trigger removed, replay, stocks restored. Both unpaid, primary Rp140,000 each, no paid receipt. Stay closed 8201c743-007a-4fce-a016-2118f953aa9b, Trans closed d2458b8c-ee10-4c26-b03d-26341f62b26f, Wisata unchanged. Eleven API-level + two controlled partial, five own cells without passing actual evidence, eleven across all four origins. Formal shared 0/24. Next three direct unpaid smoke tests on closed staging, no deploy/flag changes, no paid rate assumption. This is preflight, not formal Trip-OFF isolation or payment/voucher independence.

## 1 December 2026 20:11 WIB — direct unpaid preflight partial result

[46652855282](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46652855282), artifact [15492025975](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46652855282/artifacts/15492025975): TRN RT-D9C1CC2AFF and WIS WJ-IJKS5YH7 PASS_DIRECT_UNPAID, stock reserved then restored, cleaned=true, versionsUnchanged=true, all transaction gates closed. STY stopped before creation on incorrect SQL column names check_in/check_out (pinned schema uses check_in_date/check_out_date). No Stay booking created. Retry STY only, exact same versions, preapproval SQL EXPLAIN against pinned schema; carry previous TRN/WIS results, do not repeat. These are not formal Trip-OFF paid independence tests. Formal release remains blocked by paid policy, independent review and joint evidence.

## 1 December 2026 20:14 WIB — owner approved Trans policy

Owner confirmed 90% refund / 10% cancellation deduction for eligible paid rentals; unpaid Rp0. See [policy](./PM030-TRANS-REFUND-POLICY.md). Previous numeric-policy blocker resolved. Actual paid E5 and two-hotel single-checkout subset queued after exact direct preflight. Full E1 requires both peers, not proven by two-hotel subset. No new test PASS claimed. Production still NO-GO.

## 2 December 2026 — explicit prepaid candidate CI green

Old E5 run 46654872476 cancelled before execution by 46765133106, no staging mutation. Candidate 3c1241bcf5e48d629261ba0b8a64ff043cc2db49 requires `simulated_prepaid` for new/revised combined checkout; direct rental pickup methods remain unchanged, exact legacy replay supported. Both [push CI 46768350685](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46768350685) and [PR CI 46768362756](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46768362756) SUCCESS. Direct unpaid preflight 46653969555 SUCCESS. New E5 window builds exact candidate without secrets, validates both CI runs and previous closed versions, requires owner approval, rejects pickup checkout before any HOLD, tests prepaid two-hotel checkout and 90% rental refund, preserves provider policy and verifies stock/journal/replay. Close all transaction flags afterward; retain approved 90% numeric policy in isolated staging only (cancellation disabled). No new E5 PASS claim; no production change. Full mixed-provider E1 still pending.

## 2 Dec 2026 — E5 rejected before charge; candidate deployed closed

[46801768307](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46801768307): gate + package PASS, execute failed HTTP 400 at prepaid checkout. Artifact 15567147275 confirms exact RT-9C5193650B cancelled unpaid, stock restored, restored=true, candidateDeployedClosed=true; Stay f4f0af88-b827-4076-b928-6d96321684be and Trans 5703836d-7deb-4511-93ca-cad21de50e7d (3c1241b), staging numeric policy 90, gates closed. No E5 acceptance upgrade. Specific API error not captured by old script; root cause not established. Reviewed package 15567101133 inspected, WASM contains explicit prepaid method. Retry reuses exact package, verifies old fixture unpaid/cancelled/no origin order, checks counts, tests runtime method discrimination against cancelled fixture (cannot charge) before and after scoped activation, validates cached offers, records redacted error codes and state, and never retries payment on an uncertain order. Production untouched.

## 2 Dec 2026 — E5 actual financial assertions passed, aggregate count assertion failed

Run 46802947889 artifact 15566874928 inspected: RT-761CD8F46D, one payment Rp5,640,000, rental Rp140,000 refunded Rp126,000 (90%), hotel refund Rp5,500,000, total refund Rp5,626,000, retained Rp14,000, both replays and stock restoration passed, restored=true. Workflow failed only at final `bookings` count (actual 42, expected 40), because lodging confirmation inserts a booking per hold and preserves cancelled history. Stay closed ac2919a0-23f7-4c50-a349-4c0a89042350, Trans closed b8a9c596-354e-49a5-9ed0-c33266409368. Read-only reconciliation checks exact linked cancelled bookings, journals, totals and closed versions, no new paid transaction, no deploy. E5 functional evidence exists; final audit pending. Full E1 and formal joint acceptance remain pending.

## 2 Dec — read-only audit semantic correction

Run 46803831080 passed gate and both provider count checks, then rejected the historical order state CONFIRMED while expecting CANCELLED. Source `db/origin-primary-cancellations.sql` and `src/origin_checkout.rs` at 3c1241b explicitly retain CONFIRMED checkout state and derive the public CANCELLED status from a done primary cancellation journal. Correct the audit to require CONFIRMED internally plus done primary and both line cancellation journals, cancelled linked bookings, canonical cancelled public status and refund totals. This is an audit assertion defect, not a new transaction failure; preserve prior actual E5 evidence. No new paid transaction or deployment, no production changes.

# JogjaTrip provider handoff — 2 Dec 2026 (E5 complete)

Staging only; not production release approval. All three latest candidates are deployed with transaction flags closed; all candidate CI green and provider PRs ready for review (not merged/approved).

| Provider | Candidate | Staging | PR |
|---|---|---|---|
| Stay | c64d6d953f5461f4ef6e776db41fabd35505475e | https://jogjastay-interop-02.jogjawisata.workers.dev | https://github.com/FaridAzis/jogjastay-hotel-service/pull/28 |
| Trans | 3c1241bcf5e48d629261ba0b8a64ff043cc2db49 | https://jogjatrans-interop-02.jogjawisata.workers.dev | https://github.com/FaridAzis/jogjatrans-service/pull/27 |
| Wisata | ca843d56bb921c329ab109544a06152b0f45c08d | https://jogjawisata-interop-staging.vercel.app | https://github.com/FaridAzis/jogjawisata-service/pull/8 |

- Latest closed versions: Stay 9e650f0d-0e02-4cf5-8453-c71dff18a4b4; Trans 171ea86b-1ab2-4500-9f26-4483fa7a52da; Wisata dpl_DMQzg2wfDMwASUyepkZvJgSYcEzU.
- Contract 0.2/0.3 prerequisite and six canonical on-demand directions: see [acceptance ledger](./PM030-REAL-ACCEPTANCE-MATRIX.md). On-demand direction tests are not 24h monitoring.
- Actual API evidence: Stay E2–E5, Wisata E2–E5; E6 for both controlled response-loss partial. Trans E2 PASS_API_ONLY [46646515627](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46646515627), exact unpaid abandonment and cleanup; Trans E3/E4 actual API PASS [46651551527](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527), scoped stale quote, rollback, unpaid cleanup; 12 API-level + 2 partial, 10 without passing actual evidence across four origins; formal shared 0/24 complete.
- Trans owner confirmed 90% refund / 10% cancellation deduction for eligible paid rental, unpaid Rp0, 1 Dec 20:14 WIB. [Policy](./PM030-TRANS-REFUND-POLICY.md). Actual origin E5 and final read-only audit PASS [46804099221](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46804099221). Fixture 50% is not policy. Stay/Wisata existing evidence is not blanket authorization for any new mutation.
- JogjaTrip can continue executor implementation and local/mock tests against final contract now. For real integration coordinate exact staging window, scoped secrets, reviewed candidate SHA, synthetic inventory and owner approval; do not use production.
- Remaining shared: real E1–E6 four origins, screenshot/log/correlation/event evidence, independence, 24h observation, PM/owner signoff. Do not edit manifest to PASS without actual evidence.

Direct unpaid staging preflight all three PASS (46653969555). Formal independence still requires controlled Trip isolation, full payment/receipt and joint evidence. Remaining own E1 (three), Trans E6, and two E6 partial upgrades require actual paid execution and joint evidence; numeric refund policy now confirmed.

- Direct unpaid staging preflight [46652855282](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46652855282): Trans and Wisata passed and cleaned; Stay test SQL mismatch before booking; retry only Stay. All deployed versions unchanged. This does not certify formal independence.

- 2 Dec: new Trans prepaid candidate `3c1241bcf5e48d629261ba0b8a64ff043cc2db49` CI push/PR both SUCCESS; PR #27 updated. **Not yet deployed**; current staged Trans remains 5d78180 until protected E5 window. New/revised combined checkout requires `simulated_prepaid`, direct rental retains pickup; shared provider wire unchanged. Old E5 workflow cancelled before execution. Direct unpaid preflight all 3 passed (46653969555). Staging E5 and full mixed-provider E1 still pending.

- 2 Dec: Trans 3c1241b now deployed closed at 5703836d-7deb-4511-93ca-cad21de50e7d; Stay f4f0af88-b827-4076-b928-6d96321684be. E5 run 46801768307 rejected prepaid request 400, exact unpaid fixture cleaned, all stock restored; E5 not passed. Specific error not captured; diagnostic retry prepared with runtime verification before any new booking. No production release.

- Latest authoritative 2 Dec checkpoint: E5 PASS, https://github.com/FaridAzis/jogjatrans-service/actions/runs/46804099221, 90% rental, refund Rp5,626,000 of Rp5,640,000; all restored, exact active closed versions in table above. Package 1 closed. Package 2 next. Older bullets above are historical only. Formal shared acceptance remains 0/24; no production release.

## Latest 2 Dec update — Trip read-only request

Trans E1 actual API PASS [46808089945](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46808089945), four lines, one payment, all stock restored. Active closed versions per restored artifact: Stay 9e650f0d-0e02-4cf5-8453-c71dff18a4b4, Trans 171ea86b-1ab2-4500-9f26-4483fa7a52da, Wisata dpl_DMQzg2wfDMwASUyepkZvJgSYcEzU. This supersedes earlier version entries. 13 provider API cases, 2 partial, 3 unrun. The three provider SHA values in the existing table remain the deployed source candidates. New GET-only authentication candidates are not yet deployed; see [read-only preparation](./PM030-JOGJATRIP-READONLY-PREPARATION.md). Trip #74 open/unmerged at last check. Do not share raw secrets. No new transaction window for the read-only stage.

## Latest verified deployment — 2 Dec 2026

[46810490916](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46810490916) SUCCESS 2/2, artifact 15571266704: PASS_CLOSED_READONLY_CANDIDATES. All ten provider CI passed. Deployed Stay f0d4589c616c43c446459a5de7cdc1f329e45df6 / 6c9b5045-6811-4f3b-a923-c6eb58beb65a, Trans a2fd970e540860822406a811cca384465a58284f / 74e15d2c-d9e4-46cc-a58f-2f6ec539f611, Wisata a8b95698b86c359adf126c4b4bf7eeda981719a7 / dpl_4hSvjQ4WKFKewJnWeCnfHYE1UJWy. Stay and Trans counts unchanged, gates closed, wrong/missing token denied. fingerprintsConfigured=false; authenticatedTripGET=PENDING_TRIP_OWNER. No claim of Trip authenticated success.

Trip PR #74 updated f06ddfdafbee6d114136b815a9e9d8ee1e1c9e63, open/unmerged at inspection; checker now separates authenticatedReadOnlyPassed, fixture availability and transaction readiness. Previous checker caveat is resolved in PR candidate, not yet main.

Prepared config-only workflow `pm030-trip-readonly-configure.yml`, reuses checksummed reviewed package from 46810490916; no rebuild or rerun of E1–E5. Trigger deliberately dormant until three distinct fingerprints available, via a new activation-request marker commit (no hash values or tokens in marker). Set the three environment variables in interop-staging, then request the marker trigger and owner approval. Runner checks exact prior artifact and closed versions, all three distinct digests, no existing Trip settings, preserves transaction flags and existing secrets. Redeployment of same package applies digest/expiry configuration, not new code. If there is a partial rollout, inspect evidence before retry; do not blindly rerun. Expiry 24h from configuration start; coordinate actual GET window with Trip owner. No production change.

## Verified public inventory, 2 December 2026 11:52 WIB

[Public GET preflight 46812897308](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46812897308) SUCCESS, artifact 15571282959, result PASS_PUBLIC_READONLY_PROBE. All three public health/readiness endpoints HTTP 200 and anonymous interop capabilities HTTP 401 UNAUTHORIZED. Both date windows fixturesAvailable=true. For 2026-12-16 to 2026-12-18: H08/R0801 remaining 25, R0802 remaining 6 (checkout exclusive); HONDA_BEAT remaining 6, simulated total IDR 210000 for inclusive 3-day rental, SCOOPY remaining 7 total IDR 255000; Wisata resource 66 quota 1 on each 2026-12-16 and 2026-12-17, total IDR 10000 each. Prior E1 fixture date window 2027-04-16 to 2027-04-18 also available. These are actual public availability snapshots, not reserved inventory or authenticated capabilities/offers evidence. Refresh before use. Trip PR #74 merged at 55ff9ee1b8978aba96e271130318093452af3d78, post-merge JogjaTrip validation 46812203619 SUCCESS. Authenticated acceptance run not yet verified (46811213474 skipped). Provider deployment 46810490916 remains valid. No further deployment or transaction required for this preflight. Next blocking input: three distinct Trip-generated SHA-256 fingerprints, approved staging configuration, then Trip owner executes main authenticated read-only workflow. No token values in this document. Remaining E1/E6 and formal joint acceptance unchanged.

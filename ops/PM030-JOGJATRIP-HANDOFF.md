# JogjaTrip provider handoff — 1 Dec 2026, 20:03 WIB

Staging only; not production release approval. All three latest candidates are deployed with transaction flags closed; all candidate CI green and provider PRs ready for review (not merged/approved).

| Provider | Candidate | Staging | PR |
|---|---|---|---|
| Stay | c64d6d953f5461f4ef6e776db41fabd35505475e | https://jogjastay-interop-02.jogjawisata.workers.dev | https://github.com/FaridAzis/jogjastay-hotel-service/pull/28 |
| Trans | 5d78180d4438465d51eb28bea7dec5a40197b108 | https://jogjatrans-interop-02.jogjawisata.workers.dev | https://github.com/FaridAzis/jogjatrans-service/pull/27 |
| Wisata | ca843d56bb921c329ab109544a06152b0f45c08d | https://jogjawisata-interop-staging.vercel.app | https://github.com/FaridAzis/jogjawisata-service/pull/8 |

- Latest closed versions: Stay 8201c743-007a-4fce-a016-2118f953aa9b; Trans d2458b8c-ee10-4c26-b03d-26341f62b26f; Wisata dpl_FHJb2nfaEL1cEh5sX5prvkhEAhqj.
- Contract 0.2/0.3 prerequisite and six canonical on-demand directions: see [acceptance ledger](./PM030-REAL-ACCEPTANCE-MATRIX.md). On-demand direction tests are not 24h monitoring.
- Actual API evidence: Stay E2–E5, Wisata E2–E5; E6 for both controlled response-loss partial. Trans E2 PASS_API_ONLY [46646515627](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46646515627), exact unpaid abandonment and cleanup; Trans E3/E4 actual API PASS [46651551527](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46651551527), scoped stale quote, rollback, unpaid cleanup; 11 API-level + 2 partial, 11 without passing actual evidence; formal shared 0/24 complete.
- Trans owner confirmed 90% refund / 10% cancellation deduction for eligible paid rental, unpaid Rp0, 1 Dec 20:14 WIB. [Policy](./PM030-TRANS-REFUND-POLICY.md). Protected staging E5 test queued; not yet actual paid PASS. Fixture 50% is not policy. Stay/Wisata existing evidence is not blanket authorization for any new mutation.
- JogjaTrip can continue executor implementation and local/mock tests against final contract now. For real integration coordinate exact staging window, scoped secrets, reviewed candidate SHA, synthetic inventory and owner approval; do not use production.
- Remaining shared: real E1–E6 four origins, screenshot/log/correlation/event evidence, independence, 24h observation, PM/owner signoff. Do not edit manifest to PASS without actual evidence.

Next: three actual direct unpaid staging preflight cases with no flag change. Formal independence still requires controlled Trip isolation, full payment/receipt and joint evidence. Remaining own E1 (three), Trans E5/E6, and two E6 partial upgrades require actual paid execution and joint evidence; numeric refund policy now confirmed.

- Direct unpaid staging preflight [46652855282](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46652855282): Trans and Wisata passed and cleaned; Stay test SQL mismatch before booking; retry only Stay. All deployed versions unchanged. This does not certify formal independence.

- 2 Dec: new Trans prepaid candidate `3c1241bcf5e48d629261ba0b8a64ff043cc2db49` CI push/PR both SUCCESS; PR #27 updated. **Not yet deployed**; current staged Trans remains 5d78180 until protected E5 window. New/revised combined checkout requires `simulated_prepaid`, direct rental retains pickup; shared provider wire unchanged. Old E5 workflow cancelled before execution. Direct unpaid preflight all 3 passed (46653969555). Staging E5 and full mixed-provider E1 still pending.

- 2 Dec: Trans 3c1241b now deployed closed at 5703836d-7deb-4511-93ca-cad21de50e7d; Stay f4f0af88-b827-4076-b928-6d96321684be. E5 run 46801768307 rejected prepaid request 400, exact unpaid fixture cleaned, all stock restored; E5 not passed. Specific error not captured; diagnostic retry prepared with runtime verification before any new booking. No production release.

# JogjaTrip provider handoff — 1 Dec 2026, 19:25 WIB

Staging only; not production release approval. All three latest candidates are deployed with transaction flags closed; all candidate CI green and provider PRs ready for review (not merged/approved).

| Provider | Candidate | Staging | PR |
|---|---|---|---|
| Stay | c64d6d953f5461f4ef6e776db41fabd35505475e | https://jogjastay-interop-02.jogjawisata.workers.dev | https://github.com/FaridAzis/jogjastay-hotel-service/pull/28 |
| Trans | 5d78180d4438465d51eb28bea7dec5a40197b108 | https://jogjatrans-interop-02.jogjawisata.workers.dev | https://github.com/FaridAzis/jogjatrans-service/pull/27 |
| Wisata | ca843d56bb921c329ab109544a06152b0f45c08d | https://jogjawisata-interop-staging.vercel.app | https://github.com/FaridAzis/jogjawisata-service/pull/8 |

- Latest closed versions: Stay d22e7a7a-0f4f-45d9-971b-d0be5fa83fe2; Trans 25d8a2ae-cac8-4a3f-ad5b-76632941e434; Wisata dpl_FHJb2nfaEL1cEh5sX5prvkhEAhqj.
- Contract 0.2/0.3 prerequisite and six canonical on-demand directions: see [acceptance ledger](./PM030-REAL-ACCEPTANCE-MATRIX.md). On-demand direction tests are not 24h monitoring.
- Actual API evidence: Stay E2–E5, Wisata E2–E5; E6 for both controlled response-loss partial. Trans E2 failed; recovery [46644182604](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46644182604) verified unpaid reservation cancelled and gates restored. 8 API-level + 2 partial, 14 without passing actual evidence; formal shared 0/24 complete.
- Trans paid refund numeric policy not approved; fixture 50% must not be treated as policy. No paid transaction needing Trans cancellation until approved policy. Stay/Wisata existing evidence is not blanket authorization for any new mutation.
- JogjaTrip can continue executor implementation and local/mock tests against final contract now. For real integration coordinate exact staging window, scoped secrets, reviewed candidate SHA, synthetic inventory and owner approval; do not use production.
- Remaining shared: real E1–E6 four origins, screenshot/log/correlation/event evidence, independence, 24h observation, PM/owner signoff. Do not edit manifest to PASS without actual evidence.

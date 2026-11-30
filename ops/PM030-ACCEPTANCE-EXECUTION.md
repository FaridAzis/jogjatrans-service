# PM030 acceptance execution gate — 30 Nov 2026

All three staging deployments are online. Latest: Stay 0ef74c6 / 0a66c07c-67e0-48b1-a854-dfc41c5a80a1; Trans 151074b / 788445a2-39a7-4fea-865c-4a09af7a7ccd; Wisata e3bbb10 / dpl_CMtzdAXtKVTqqUrLEJ5BTWZXw9Y7. Public catalogue 6/6 PASS run 46424766513; final Wisata -> Trans credential paired and provider capabilities GET HTTP 200 run 46426535767. Wisata readiness HTTP 200 after redeploy. All six directed provider transaction credential pairs are configured; remaining consumer-side authentication and two Wisata event reads are not proven. Trip credentials remain with the Trip operator.

## Required next execution
- Discover actual synthetic candidate resource IDs, dates, live price/stock; save artifact. Availability is not a reservation and must be checked again immediately before mutation. No ordinary production hostname or database.
- Use exact pinned shared checker 2b6e8f2f830761bbcf41d06a920dc1f538a052c1, first read-only, then approved staging mutations with distinct QA transaction identities and event reader. Do not retrieve existing encrypted secrets, overwrite partner bindings, use production keys or post secret values.
- Trans provider refund policy is still not established. Do not enable cancel or run paid confirmation that cannot be reconciled until explicit staging policy and cancellation cleanup are verified. Existing local 50 percent fixture is not evidence of policy.
- Activate only approved staging feature gates, verify dependencies and restore safe state on failure. Canonical / legacy checker and acceptance matrix must record evidence independently. No official acceptance cells passed merely by setup/CI/catalogue.
- Trip PR50 operator approval and staging tokens still needed. Production merge, activation and 24-hour monitoring remain distinct PM gates.

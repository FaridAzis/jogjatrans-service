# PM030 — Window A Booking GET-only: FINAL PASS & CLOSED (5 December 2026)

## Executive status

**WINDOW_A_BOOKING_GET_ONLY = PASS_CLOSED_3_OF_3**, verified against actual live JogjaTrip main checker, post-checker Worker/Vercel serving versions and protected SQL preservation evidence. This status covers **staging booking canonical reader GET-only**, not production release, Window B, catalog, paid acceptance, or I6.

- Approved window: **Saturday, 5 Dec 2026, 20:45–21:45 WIB** (13:45–14:45 UTC), `START_AT=1796478300`, `EXPIRES_AT=1796481900`.
- Trip checker started **21:06:04 WIB**, before the latest 21:36 WIB runner-admission cutoff.
- All three approval URLs: [provider owner](https://github.com/Sapexxx/jogjatrip-itinerary/issues/65#issuecomment-7439207655), [Trip owner](https://github.com/Sapexxx/jogjatrip-itinerary/issues/65#issuecomment-7439073586), [PM](https://github.com/Sapexxx/jogjatrip-itinerary/issues/65#issuecomment-7439208337). Provider owner and PM comments are distinct roles represented by the same stated operator; not two independent individuals.
- Source of complete GitHub coordination: [JogjaTrip issue #65 final closure](https://github.com/Sapexxx/jogjatrip-itinerary/issues/65#issuecomment-7439394379).

## 1. Actual JogjaTrip live GET checker: PASS

- [GitHub Actions run 47528597803](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47528597803) — `workflow_dispatch`, branch `main`, commit `d6f94d4bf075579f5da70ef5d810c4dc6f032f98`.
- Result: **SUCCESS**, live-get job **SUCCESS**.
- Observed log markers: `PASS_EVENT_AUTH_CANONICAL_GET`, `PASS_WINDOW_A_SCOPED_GET`, `PASS_WINDOW_A_BASELINE_INVARIANTS`.
- All three providers (hotel, transport, wisata) passed authenticated canonical booking GET, denial cases, invalid cursor, schema/pagination/replay. Trip Worker/D1 before/after baseline unchanged; partner/catalog scope intentionally excluded.
- Evidence artifact: [15935794705](https://github.com/Sapexxx/jogjatrip-itinerary/actions/runs/47528597803/artifacts/15935794705).

## 2. Actual post-checker provider closure: canonical OFF 3/3

| Provider | Prior live ON version | Final verified OFF serving version | Closure validation |
|---|---|---|---|
| JogjaStay / STY | `9e704252-c915-4cfc-9cef-d8662a984303` | `6f4aa924-3b43-458e-b093-ef1ed095940c` | Worker 100% traffic, health HTTP 200; authenticated reader GET HTTP 401 |
| JogjaTrans / TRN | `fc75db7e-51e4-424d-8033-720be3112b9a` | `e6b5c6dc-0e8d-46fb-8fdb-07859d6f86c2` | Worker 100% traffic, health HTTP 200; authenticated reader GET HTTP 401 |
| JogjaWisata / WIS | `dpl_6bTfRmWuHZQiQAbzT5sBhBrNzKtY` | `dpl_6XYSw4pWU5tDR5uPnunYsUo7Ljsm` | Vercel READY on `jogjawisata-interop-staging.vercel.app`, official project env canonical OFF, sync OFF, cancellation OFF, staging-only true |

The Cloudflare safe-stop admitted **only** the immutable reviewed OFF versions and required, before either deployment, identical staging D1/peer/secret-binding identities, identical all other plain envs except canonical true→false, original bounded reader epochs, cron empty, approved 90% Trans refund policy. It did not run migrations or change source code, transaction data, token values, scheduler, production, Window B or I6.

## 3. Fresh protected post-closure database and safety audit: PASS

- [GitHub Actions #47529138176](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47529138176), **COMPLETED SUCCESS**, protected `interop-staging` job owner-approved, commit `648bd38e5601d4d10b69199b8d043c4e4daeb593`.
- Safe-stop stage reported **`PASS_STY_TRN_CLOSED`** with actual serving IDs.
- Database result: **`PASS_POSTDEPLOY_DATA_VERCEL_METADATA_EXTERNAL_REQUIRED`**, `preservationPassed=true`, `workerGuardrailsPassed=true`, `failures=[]`.
- Canonical journal count AND upper sequence: **STY 128/128, TRN 56/56, WIS 78/78 — total 262/262 PASS**.
- Stock/availability invariants: **STY/TRN/WIS inventory 3/3 preserved**.
- Six inbound inbox cursors: **6/6 unchanged**.
- Both Cloudflare Worker scope staging; canonical, booking sync, catalog sync, interop cancel OFF; cron 0; required protected binding names present; Trans refund policy unchanged.
- Artifact containing the closure-safe-stop JSON and post-closure preservation JSON: [15936039314](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47529138176/artifacts/15936039314).

**Important metadata qualification:** The protected GitHub runner's Vercel *metadata* API returned HTTP 403 (`guardrailsPassed=false` for that runner-only check). It did **not** indicate database preservation failure. Official, separate Vercel connector verification confirmed the exact WIS READY alias, source pin, staging scope, protected entries, and closed flags. Do not label the GitHub runner's Vercel metadata check PASS.

## 4. Sign-off matrix

| Gate | Result |
|---|---|
| Security provider ACK | 3/3 PASS (retained prior evidence) |
| Exact-slot ACC Trip and PM/provider | Complete |
| Post-config ON readiness | 3/3 PASS; protected [#47526898388](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47526898388) |
| Distinct role-specific LIVE approval URLs | 3/3 complete |
| Actual JogjaTrip single main GET-only checker | PASS — #47528597803 |
| STY/TRN/WIS canonical OFF serving after checker | 3/3 PASS — #47529138176 + official Vercel |
| Post-closure journal count+upper | 262/262 PASS |
| Post-closure stock/fixtures | 3/3 PASS |
| Post-closure inbox cursors | 6/6 PASS |
| Production, paid checkout, scheduler/sync, Window B, I6 | **NO-GO / OFF**, not authorized by this acceptance |
| Four-system continuous 24-hour sync observation | **Not established by Window A**, do not claim completed without a separate evidence run |
| Final PDF/ZIP submission package, browser screenshots and formal release sign-off | Assemble/verify separately against PM acceptance matrix |

## 5. Handoff and remaining obligations

1. Preserve this closure checkpoint and both immutable original GitHub Actions artifacts as primary evidence. Do **not** re-run the PASS main checker.
2. Keep all canonical/sync/cancel and business mutation flags OFF. Any future live window requires a newly approved bounded slot, exact reviewed serving versions, authorizations and independent readiness.
3. For the course deadline **6 December 2026**, assemble requested final submission evidence (links, artifacts, screenshot captures, acceptance matrix, report and ZIP). Clearly mark items not evidenced by this GET-only window.
4. Continuous 24-hour monitoring, production release and I6 remain independent gates. This document does **not** certify those gates.

**Issued for PM030 staging interoperability handoff on 5 December 2026, after verified final closure.**

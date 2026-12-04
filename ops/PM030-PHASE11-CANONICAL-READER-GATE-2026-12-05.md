# PM030 Fase 11 — provider-only staging canonical reader recovery gate (5 Des 2026)

**Status:** REQUESTED_FOR_APPROVAL. **This document is a change proposal, NOT authority to mutate** Cloudflare, Vercel, D1/Turso, tokens, aliases or live booking routes.

## Verified baselines

Evidence [read-only #47402122822](https://github.com/FaridAzis/jogjatrans-service/actions/runs/47402122822):
- **STY** `jogjastay-interop-02`; serving 100% `57baef1e-5d67-4a14-adba-966bd9f37fa1`; `BOOKING_EVENT_SCOPE=staging`; canonical `false`; reader START/EXPIRES `1796405400/1796409000` **expired**; canonical journal **128**. Current peer-map and dedicated-reader secret *binding names* visible; values NOT readable/attested.
- **TRN** `jogjatrans-interop-02`; serving 100% `4edfc2f3-959c-41ae-9c0d-074bd0878653`; scope staging, canonical `false`; **both reader START/EXPIRES absent**; canonical journal **56**. The reader source exists at commit `fb5fb5a` (`src/booking_events.rs` and `src/lib.rs include!`), but it is **NOT proved to be the compiled contents of 4edfc2f3**. Do not assume adding vars is sufficient.
- **WIS** dedicated Vercel project `jogjawisata-interop-staging`; actual alias `jogjawisata-interop-staging.vercel.app` points to **`dpl_qWpsDn9wgC9GYCaMb1wyVBmZenDZ` READY**, NOT project latest `dpl_8Kuk3t1V2StC7XDuqVVvuFcsavJR` READY. Project-level environment canonical `false`, scope staging, `WISATA_STAGING_ONLY=true`, reader START/EXPIRES `1796230800/1796238000` **expired**. Aliased deployment's frozen env still unverified. Turso canonical journal **78**.
- Combined point-in-time counts **262 = 128/56/78**; **NOT** proof full row-preservation, private token match, complete sync or formal acceptance.
- Internal 18/18 PASS, public GET/negative-auth 32/32 PASS, fixture-based form QA 3/3 PASS. Do not repeat without precise regression cause.

## Priority P0 admission gates (ALL required)

1. **Read-only journal + baseline:** run [deeper canonical row audit](https://github.com/FaridAzis/jogjatrans-service/actions/workflows/pm030-phase11-row-audit.yml) with explicit protected approval. Require contiguous `sequence=1..N`, valid canonical event payload fields/UTC dates, no truncated page, `count>=128/56/78`; capture fingerprint of ordered *non-secret* canonical projection. This is a **new baseline fingerprint**, not automatically a match against older unrecorded hashes. Capture before/after inventory, inbox cursor and peer-map preservation separately.
2. **Actual code provenance:** TRN has to substantiate whether `4edfc2f3` contains the dedicated itinerary reader at `src/booking_events.rs` candidate `fb5fb5a`; verify from immutable deployed artifact/version/source mapping. If not present, prepare a scoped and reviewed **staging-only code deployment** with targeted tests before adding reader vars. Do not infer from unrelated coordination branch.
3. **WIS active deployment:** inspect frozen environment of **`dpl_qWps...`** and reconcile project vars/deployment version, Turso binding and alias; do not promote latest deployment because it is READY.
4. **Private credentials:** vault operator attests `STY↔HOTEL MATCH/BLOCKED`, `TRN↔TRANSPORT MATCH/BLOCKED`, `WIS↔WISATA MATCH/BLOCKED`, plus uniqueness/collision checks. Never post values, fingerprints/hashes of credentials, or screenshots showing secrets.
5. **Distinct config approvals:** authorized provider owner/operator with explicit `APPROVED_CONFIG_CHANGE_STAGING_ONLY` for each exact provider, scope, key/value non-secrets, active version, rollback, and changed traffic or WIS alias plan. JogjaTrip owner and PM separately approve safe staging changes if their review is required. Existing coordination instructions or plan approval are NOT approvals to mutate.

## Proposed time slot — NOT approved

5 Dec 2026 **03:00–03:40 WIB** = 4 Dec **20:00–20:40 UTC**, tentative reader `START_AT=1796414400`, `EXPIRES_AT=1796416800`. If review or deployment+audit cannot finish with **>=9 minutes still remaining**, drop the slot and approve a new one; never reuse expired reader windows. NEVER provision these times based solely on this proposal.

## Proposed config-only changes AFTER all approval gates

- **STY** staging Worker: `BOOKING_EVENT_CANONICAL_ENABLED: false→true`, reader START_AT/EXPIRES_AT old→approved fresh UTC slot, **no other keys**.
- **TRN** staging Worker: only after compiled source proved present (otherwise separately approved reviewed deploy), `BOOKING_EVENT_CANONICAL_ENABLED: false→true`, **create the two missing** reader time vars for approved UTC slot, **no other keys**.
- **WIS** dedicated staging Vercel project production *environment of this staging-only project*: only after frozen alias env inspected, approved canonical flag and reader start/end. A project-env edit **alone does not change the frozen env of an existing deployment**; exact reviewed redeploy and alias version mapping required, with no unapproved alias promotion.
- **Preserve** D1/Turso tables, inventory, peer reader map, existing secret bindings, sync/transaction feature flags, cron, and production Worker/project.

## Window A HTTP GET / logging invariants

Reader is GET-only `/api/v1/interop/booking-events`. Expected 200 valid scope, 401 anonymous/invalid/negative scope, 400 invalid cursor **after valid authentication** (auth-first), stable pagination and replay.

A GET **may create an authorized observability-only side effect**:
- STY: `src/worker.mjs` wraps authenticated request in `incomingLog`; `src/interop-log.mjs` inserts logs and prunes old log rows when `INTEROP_LOG_ENABLED=true`.
- TRN candidate: `src/lib.rs` wraps `BOOKING_EVENTS` through `log_record` when logging enabled, writing `interop_log` with retention prune. Requires serving-source proof before applying candidate behavior to active `4edfc2f3`.
- WIS: `app.py @after_request` + `interop_monitor.flush`/interop log can write observable trace/log records where enabled.

**Allowed only if separately reviewed:** bounded `interop_log` / `interop_monitor` audit INSERT plus documented retention DELETE for the GET, non-sensitive and within scope. **Not permitted:** any write to canonical/legacy booking outboxes, booking records, payment/refund, HOLD, stock/quota, booking_event_inbox/cursor/sync state, credentials, flags, schedules, Trip D1 sync or production. Take explicit before/after counts/cursor/stock checks. Reject any unexpected writes, even if HTTP returned 200. No guarantee of zero write claimed.

## Approval + execution checklist

- [ ] All P0 evidence gates: row integrity 3/3, peer-map baseline, source/version, Vercel alias/frozen env and token MATCH 3/3.
- [ ] Provider-owner separate config approval for STY, TRN, WIS, identifying executing operator.
- [ ] Reviewed config-only deploy, 100%-serving/aliased versions and after-audit 3/3 READY (journal/cursor/stock/flags preserved).
- [ ] Separate *LIVE GET-only Window A* approval comments by provider owner, Trip owner, PM for same UTC slot and exact serving version.
- [ ] Fresh `phase11-window-a-positive-auth.yml` dispatch only within valid window; 200, 400, 401, pagination, replay, and post-audit verification. Re-run only failed scopes with new approvals.
- [ ] Evidence: immutable GitHub workflow/artifact links, current versions, fingerprints, pre/post invariant diffs, screenshot metadata without secrets, 3/3 PASS or BLOCKED.

**Fallback:** If P0 not approved, do not deploy or run live GET. Report blocker accurately and retain previous successes. **Window B, production, I6: NO-GO.**

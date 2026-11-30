# JogjaTrans — Contract 0.3 staging acceptance runbook

Status: **candidate / NOT accepted**, 2026-11-30. Final reference: [PM decisions](https://github.com/Sapexxx/jogjatrip-itinerary/blob/2b6e8f2f830761bbcf41d06a920dc1f538a052c1/docs/PM_DECISIONS_2026-11-30.md), contract commit `2b6e8f2f830761bbcf41d06a920dc1f538a052c1`. Prepared against candidate `e6eb0e8d13b642fdd8c9c4917bee2b0aefbb9b41`. No deployment, secrets, or acceptance results are implied.

## Environment and evidence gates

- Candidate staging origin from source configuration: `https://jogjatrans-interop-02.jogjawisata.workers.dev` (verify actual deployment and owner-approved isolation before any write). Production: `https://jogjatrans-service.jogjawisata.workers.dev`.
- Dedicated staging D1 binding, not the database ID in root wrangler.toml. Review db/schema.sql and additive migrations for simulated payment, origin journals, cancellation/wire, canonical events, sync state, log, review, partial cancellation and atomic payment. Preserve existing records and validate migrations on a copy first. Explicit cancellation refund percentage must follow approved provider policy; no default invented.
- Record exact source SHA, deployment ID, database identity (non-secret), flags, scope=staging, peer origins, token separation checks, test time UTC/WIB. Never print credentials, raw customer details or payment secrets.
- Run the final pinned checker in read-only mode first. Run the legacy 0.2 checker in isolated staging and the final checker mutation mode only after verifying the exact approved origin and synthetic fixture inventory. Final checker requires `--staging-ack` equal to the staging origin, `--confirm`, separate partner identities and event reader when advertised. Never target production with a mutating checker.
- Require canonical event schema v1, transitions HOLD/RELEASE/EXPIRE/CONFIRM/CANCEL/payment/direct booking, reception by both peer providers, exclusive cursor, no advance on failure, replay, no PII, authoritative recheck. Measure lag using event occurredAt and persisted receiver timestamp; p95 <=5 min for Workers; record actual Wisata lag. Require 30 simultaneous holds against one unit and a separate direct/partner race, with only one success and no oversell.
- Compiled Worker on disposable local D1 includes 30-way hold and newly added direct/partner race; latest CI not yet fully verified. Final external checker and HTTPS staging remain pending.

## Acceptance evidence matrix — owner origin JogjaTrans

All rows are **PENDING** until actual isolated HTTPS staging evidence exists. Use unique TRN-prefixed parent correlationId and documented line IDs, timestamp, screenshot, export of all pages of correlated logs, and stock/settlement evidence. Do not promote a local fixture result to PASS.

| Case | Required result | Date / correlationId / screenshot / logs / verdict |
|---|---|---|
| E1 | Main product + two products per peer; one checkout, stock delta, voucher per confirmed line, allocation, two event readers | PENDING |
| E2 | Add-on sold out during hold; remove affected line, changed total, renewed consent, no charge on rejected line | PENDING |
| E3 | Any price change; old/new total, reject stops, accept uses new quote | PENDING |
| E4 | Simulated payment failure; all holds released, stock restored, released events, no charge | PENDING |
| E5 | Policy-approved partial refund after payment; exact refund, same replay, GET original receipt, reversal equals refund | PENDING |
| E6 | Peer unavailable; distinguish unreachable from sold out, no duplicate payment, preserve uncertainty and reconcile | PENDING |
| E1 without Trip | Repeat E1 with JogjaTrip deliberately unavailable only in approved staging; providers remain autonomous | PENDING |

Also retain separate E8/E9 recovery regression evidence. Global PM acceptance is 24 E1–E6 cells across four origins plus three E1 independence repeats, not seven cases alone. UI checklist: native add-on selection before pay, max three per type, no external booking links, one total, hold countdown, separate payment/reservation states, policy and voucher per line.

## Deployment / rollout hold points

1. Verify migration compatibility, isolation and exact deployment SHA; run both checker versions with evidence. No production writes.
2. Verify all four consumers are dual-contract compatible, provider flags off by default. Obtain release gate approval in FLAGS.md.
3. Production code deployment flags off, legacy read-only checker; after dual-consumer gate, progressively enable provider payment/event/cancel and read-only 0.3 checks.
4. Enable readers across four systems and collect 24-hour actual lag evidence; then progressively enable provider origin checkout.
5. Trip booking, Monitor and option B last. Advertise 0.3.0 only after all four production consumers compatible. Keep historical 0.2 wire and journal replay. Disable new work on rollback, retain existing records/cursors and drain recovery, never erase evidence.

This runbook does not authorize production activation. Each step must have owner + PM evidence. No production test transaction without separate explicit PM approval.

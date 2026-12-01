# PM030 execution checkpoint — 22:55 WIB, 30 Nov 2026

- All three canonical HTTPS read-only checks: 7 PASS per provider, 4 skipped groups each.
- Unpaid hold/release: Stay and Trans 46442229366; Wisata 46443213124, 42/42 total.
- Trans strict 30-way race 46447823243: one 201, 29 NOT_AVAILABLE; closure audit 46448762839: 12/12 PASS, both fixtures scrubbed, QA bindings/secrets absent, 90/90 invalid/anonymous requests rejected. Old ephemeral token not directly retested. Active Trans version 93ec2cf3-5fc5-443a-9393-3ad85a0aff03.
- Stay 30-way last room race 46448762839: 11/11 PASS, one 201, 29 NOT_AVAILABLE; stock restored and QA revoked. Active Stay version 0a66c07c-67e0-48b1-a854-dfc41c5a80a1.
- Wisata actual remote Turso loopback race 46453451737: one 201, 29 NOT_AVAILABLE, exactly one persisted hold. Restart/cleanup initially failed. Recovery run 46455359500: 10/10 PASS; scoped database release/scrub, restored quota, new process reads terminal hold, partner isolation, no local fallback. This is not HTTPS race acceptance or API release proof. Latest Wisata candidate a01d2488f3547a2e1c14f8f9b30fe8728d7f4d10; stable alias still previous version.
- Local mixed direct/partner race evidence: Stay run 46378473554 subtest 71; Trans run 46425314985 isolated D1. Remote mixed race next; no direct booking in ordinary production. Stay staged direct unpaid fixture may leave a single terminal synthetic audit booking, no payment or actual email delivery.
- Remaining: remote mixed races, final candidate HTTPS deployment and canonical mutations, consumer auth/events, simulated paid/cancel/refund, E1–E6 24 cells plus independence repeats, Trip operator evidence, 24h monitoring and staged release gates. Trans refund policy not established. No production activation.

## 1 December 2026 10:52 WIB

- Stay mixed staging HTTPS race 46457105052: 11/11 PASS; one direct winner, partner NOT_AVAILABLE, stock restored, unpaid direct cancellation, temporary partner revoked. One synthetic terminal direct booking retained.
- Wisata batch 46570516019: 33/33 PASS; actual Turso via loopback, mixed last ticket, simulated full refund 100%, partial 50%, legacy zero refund, replay and one refund journal per case, quota restored. Synthetic fixtures 66–69 retained, no local fallback. Not HTTPS acceptance.
- Next Trans mixed race and refund policy metadata audit; no payment activation without authoritative policy. Scope exact isolated staging, direct unpaid recovery by exact synthetic row if needed, no destructive changes.
- Trip PR #50 closed unmerged as observed 1 Dec; check successor evidence with operator; no full cross-app acceptance claimed.

## 1 December 2026 10:59 WIB

- Trans mixed HTTPS race 46571858041: 11/11 PASS; one partner winner, direct FULL, stock restored, QA closed and removed, active version bcfb0d06-197c-4397-a2a0-26bbe7b254d5. Refund percent binding absent. Do not invent policy or activate Trans paid confirmation/cancellation without verified policy.
- Next Stay HTTPS simulated payment and full/partial/legacy refund using its documented date policy, only temporary isolated staging flags; restore flags and revoke temporary partner identities. No production mutations.

## 1 December 2026 11:26 WIB

- Stay HTTPS simulated refund 46572681058: 35/35 PASS, full/partial/legacy and receipt/cancel replay, stock restored, QA revoked, closed version de52e010-4ac1-4840-864f-f1e062f4e1ed. Three synthetic audit bookings and two simulated receipts retained.
- Wisata canonical event feed 46573456960: 19/19 PASS, eleven persisted events and two independent readers via actual Turso-backed loopback. No deployed receiver/scheduler proof.
- Next combined actual scheduled Worker mutual reception using existing reader credentials; verify exact source events and no inventory mutations, restore flags and cron. This historical backlog audit is not current-lag/24h proof. Wisata deployed alias remains old; Trans refund policy absent; real 24-cell E1–E6 and production gates remain open.

## 1 December 2026 11:46 WIB

- Worker event sync run 46575988063: Trans scheduler 3 successful pulls, 25 canonical Stay events, 123 legacy Wisata events; Stay scheduler failed one attempt per peer and did not recover before the 12-minute observation deadline. Both flags/crons restored; Stay version 36257693-e48a-4757-a2a7-a158a025660d, Trans b517c409-8a69-464a-b9e2-e5b51e744631. Do not claim overall PASS.
- Stay candidate 2ece93ec: staging transport read uses existing service binding, native fetch wrapped, Wisata timeout bounded 30s and safe failure categories. Root cause not yet confirmed; retest with longer 25-minute observation and complete local tests before deployment. No production deployment or flag changes.
- Dedicated Wisata staging alias now READY at 89d7bb7, dpl_8kBgbQvtDdNtUD3AJYCMjNudVgU6, sin1; all checkout/cancel/canonical/sync flags remain off. HTTPS authenticated mutation acceptance pending. Trans documentation/source provides no approved numeric refund policy; do not invent value.

## 1 December 2026 12:16 WIB

- 46581077509 SUCCESS: actual local E1 rehearsal all three origins with four add-on lines (two per peer), simulated payment, exact allocation, vouchers, stock and replay. Not real staging acceptance.
- 46578405327 failed: Trans repeated 10 successful scheduler invocations; Stay failed both peer pulls (three cumulative failures) and remained empty. Both restored, Stay f4a45b72-0ea3-4162-9558-e02cddf2b130; Trans a3738c0d-54c0-4b70-bdaf-cd05c505ca33. Root cause not confirmed by prior logs. New Stay candidate 2ebc578 bounds staging page to 20 and persists redacted failure categories in a dedicated additive table only when explicit staging diagnostic flag enabled. Focused real scheduler test stops on diagnosed failure rather than repeating 25-minute mutual scheduler test. No new booking writes or production activation.

- Supersede diagnostic candidate 2ebc578 (CI caught catalog request page size and migration-count/parity checks) with 842bf04. Do not approve superseded workflow 46582063054. Prior migration chain remains intact and fresh schema includes additive table. No staging change from failed CI.

## 1 December 2026 12:30 WIB

- Focused diagnostic 46582227905 confirmed FETCH_FAILURE for both Stay peers, unchanged transaction counts and restored flags/crons. Final versions Stay 1b42fcd5-469e-442a-bf80-27e9d2b74116, Trans 1d736866-075b-4a73-a68d-f8227f4e61c6.
- Cloudflare release notes 2026-11-28: redirect:error requires fetch_redirect_error opt-in before compatibility date 2026-12-22; otherwise native Request/fetch throws before sending. Stay uses 2026-11-19 and no opt-in. Candidate d6c4834e7584e61772a32c8f6cf5fabea25a718b converts native event requests to manual and rejects all non-200 responses; injected fixtures unchanged. Strong documented explanation, pending actual recovery. https://developers.cloudflare.com/changelog/post/2026-11-28-fetch-redirect-error/
- Re-arm only exact known failed staging retry deadlines while Stay scheduler closed, preserve all historical attempt/failure/inbox evidence. Combined post-recovery anonymous ingress checks on all three staging hosts. No booking mutations or production change. No repeated Trans scheduler/checkout tests.

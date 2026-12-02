# JogjaTrip authenticated GET-only preparation — 2 December 2026

Scope: provider owners, isolated staging only. No HOLD/CONFIRM/RELEASE/CANCEL, actual payment, stock reservation, production changes or transaction feature flag activation for the read-only request. No raw tokens in repository, messages, logs or artifacts.

## Current actual deployment checkpoint

Source/deployment evidence: [Trans E1 PASS 46808089945](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46808089945), artifact 15569328809, restored=true. Previous E5 audit 46804099221 SUCCESS.

| Provider | Origin | Currently deployed source | Closed deployment | New GET-only candidate (CI pending) |
|---|---|---|---|---|
| Stay | https://jogjastay-interop-02.jogjawisata.workers.dev | c64d6d953f5461f4ef6e776db41fabd35505475e | 9e650f0d-0e02-4cf5-8453-c71dff18a4b4 | f0d4589c616c43c446459a5de7cdc1f329e45df6 |
| Trans | https://jogjatrans-interop-02.jogjawisata.workers.dev | 3c1241bcf5e48d629261ba0b8a64ff043cc2db49 | 171ea86b-1ab2-4500-9f26-4483fa7a52da | a2fd970e540860822406a811cca384465a58284f |
| Wisata | https://jogjawisata-interop-staging.vercel.app | ca843d56bb921c329ab109544a06152b0f45c08d | dpl_DMQzg2wfDMwASUyepkZvJgSYcEzU | a8b95698b86c359adf126c4b4bf7eeda981719a7 |

The new scope regression checks are in provider PRs #28/#27/#8 respectively. No raw tokens issued or configured yet. Actual GET proof with the Trip credential remains pending.

## Secure handoff without sending bearer tokens

Preferred: Trip operator generates three distinct random credentials locally in approved password manager or secret tooling. Format `jtr_ro_` followed by exactly 48 base64url characters (36 cryptographically random bytes). Store the raw value directly in Trip's intended staging Worker secret and GitHub Actions secret; never print or send the value in chat or repository. Share only the three lowercase SHA-256 fingerprints (64 hex characters, hash of full token) with provider operator via approved channel, plus coordinated activation window. Each provider configures its own fingerprint `TRIP_STAGING_READONLY_SHA256` and Unix epoch seconds `TRIP_STAGING_READONLY_EXPIRES_AT` within 24h of use. Credentials are non-reusable for transaction routes and expire by design. No new token is valid until candidate CI, isolated deployment and fingerprint settings are verified. Test exact credential by Trip owner workflow after approval; never use production or another partner's credentials.

| Provider | Trip Worker staging secret | Trip Actions secret |
|---|---|---|
| Stay | HOTEL_PARTNER_TOKEN | INTEROP_STAGING_HOTEL_TOKEN |
| Trans | TRANSPORT_PARTNER_TOKEN | INTEROP_STAGING_TRANSPORT_TOKEN |
| Wisata | WISATA_PARTNER_TOKEN | INTEROP_STAGING_WISATA_TOKEN |

Read-only authentication does not imply mutation readiness. Separate event feed and transaction credentials need separate scoped setup and acceptance authorization. Existing six provider-to-provider event reader directions verified previously, not Trip readers.

## Fixture/request suggestions, not a reservation guarantee

GET /api/v1/interop/capabilities
GET /api/v1/interop/offers with startDate/endDate, entityType, quantity=1, limit=20; regionId=diy:kabupaten-sleman where appropriate. Stay dates check-in inclusive/check-out exclusive. Trans rental dates inclusive; optional type=motor&withDriver=false. Wisata visit startDate=endDate; omit region filter if needed and select resourceId 66. Offers are time-limited and must be read afresh. E1 actual 2027-04-16 to 2027-04-18: Stay H08/R0801 stock 25, R0802 stock 6; Trans motor inventory 6 (previous exact Honda Beat HONDA_BEAT fixture; verify current resourceId from actual offers); Wisata destination 66, quota 1 on 2027-04-16 and 2027-04-17. All restored; historical proof only, verify requested future dates at actual read-only run. Trip checker currently queries +14/+16 days from execution date; can use fresh availability if different from historical fixtures.

## Trip checker caveat

PR #74 open at 490068cca41b481fde4d1a57d1c1894c09374226. Its cloudflare/tools/check-phase3-provider-readonly.mjs marks row.passed only if paymentSupported=true and paymentMode=simulated. Closed Stay/Trans may correctly advertise false/none while authenticated GET succeeds. Ask Trip owner to report auth and nonempty offers independently of transaction-ready status; do not enable simulated payment flags to satisfy this read-only check. CI and actual Worker-origin results are separate. Wisata normal provider expiry housekeeping may occur on GET offers; no test-induced hold or stock reservation allowed.

## Next protected actions

1. Verify all new provider CI and security scope tests, then deploy exact reviewed candidates with all existing transaction/canonical/sync gates closed. Install only each provider's approved digest and expiry after operator review, never overwrite prior unrelated credentials.
2. Coordinate provider and Trip owner GET testing; report response status, contract, durable storage, offer IDs/availability, no secret or signed offer payload in shared proof. Verify read-only token cannot authorize mutation (local regression; no live POST during this read-only phase). Verify settings and counts remain unchanged except ordinary expiry housekeeping.
3. Trip owner merges its own approved PR #74, configures secrets, runs main workflow. No Trip repo write by provider agent.
4. Later coordinate separate event feed credentials, exact synthetic resources/dates, one approved staging window per safely combined batch, E1–E6, reconciliation and restore flags after terminal cleanup. On unresolved mutation preserve recovery, stop further cases, no destructive history deletion. 24h monitoring and final PM signoff separate. No production release.

## Deployment workflow prepared

`pm030-trip-readonly-closed.yml` gates all ten exact CI runs, runs focused scope regression, packages reviewed candidates with checksums, requires protected staging owner review and checks E1 restoration before any write. The closed rollout completed before Trip provided fingerprints. For the separate config-only rollout, set Environment secrets `TRIP_STAY_SHA256`, `TRIP_TRANS_SHA256`, and `TRIP_WISATA_SHA256` in `interop-staging`. Raw tokens stay with Trip. If none supplied, deploy closed candidates only; authentication remains unconfigured. Partial/duplicate fingerprints and existing Trip credential settings fail closed. No POST on provider booking routes, no transactional feature activation. A later provider config-only rollout may be needed if fingerprints arrive after deployment. Exact read-only proof remains pending Trip's own GET execution.

## Latest verified deployment — 2 Dec 2026

[46810490916](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46810490916) SUCCESS 2/2, artifact 15571266704: PASS_CLOSED_READONLY_CANDIDATES. All ten provider CI passed. Deployed Stay f0d4589c616c43c446459a5de7cdc1f329e45df6 / 6c9b5045-6811-4f3b-a923-c6eb58beb65a, Trans a2fd970e540860822406a811cca384465a58284f / 74e15d2c-d9e4-46cc-a58f-2f6ec539f611, Wisata a8b95698b86c359adf126c4b4bf7eeda981719a7 / dpl_4hSvjQ4WKFKewJnWeCnfHYE1UJWy. Stay and Trans counts unchanged, gates closed, wrong/missing token denied. fingerprintsConfigured=false; authenticatedTripGET=PENDING_TRIP_OWNER. No claim of Trip authenticated success.

Trip PR #74 updated f06ddfdafbee6d114136b815a9e9d8ee1e1c9e63, open/unmerged at inspection; checker now separates authenticatedReadOnlyPassed, fixture availability and transaction readiness. Previous checker caveat is resolved in PR candidate, not yet main.

Prepared config-only workflow `pm030-trip-readonly-configure.yml`, reuses checksummed reviewed package from 46810490916; no rebuild or rerun of E1–E5. Use the protected activation-request workflow. Store the three fingerprints in GitHub Environment secrets for `interop-staging`, where GitHub masks their values in logs. Run 46817123940 was cancelled. Use [46817921561](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46817921561) and verify the current attempt. Runner checks exact prior artifact and closed versions, all three distinct digests, no existing Trip settings, preserves transaction flags and existing secrets. Redeployment of same package applies digest/expiry configuration, not new code. If there is a partial rollout, inspect evidence before retry; do not blindly rerun. Expiry 24h from configuration start; coordinate actual GET window with Trip owner. No production change.

## Configuration workflow validation correction

Run 46811670745 failed workflow parsing before any job because the top-level `jobs:` key was omitted when extracting the config-only workflow. Restore that key. No deployment, credentials, flags or data were changed by the rejected workflow. The activation-marker path remains the only trigger. Do not create the marker until the three fingerprints are available and owner-approved; do not rerun the completed deployment.

## Separate event-feed and joint acceptance handoff (prepared, not activated)

Provider source checks at deployed candidates f0d4589 / a2fd970 / a8b9569 confirm a separate inbound reader map `BOOKING_EVENT_FEED_KEYS` with peer identity `itinerary`. Trip's `cloudflare/src/booking-event-feed.ts` at f06ddfd requires the following distinct outbound secrets:

| Provider | Provider's event-reader identity | Trip staging secret |
|---|---|---|
| Stay | itinerary (in BOOKING_EVENT_FEED_KEYS) | BOOKING_EVENT_HOTEL_TOKEN |
| Trans | itinerary (in BOOKING_EVENT_FEED_KEYS) | BOOKING_EVENT_TRANSPORT_TOKEN |
| Wisata | itinerary (in BOOKING_EVENT_FEED_KEYS) | BOOKING_EVENT_WISATA_TOKEN |

Use separate random reader credentials (32–256 characters, no whitespace, distinct across peers and from all booking/GET-only/signing/operator secrets). Preserve all existing provider-to-provider reader entries; never replace a write-only secret map using incomplete values. No raw credential in this document. If an operator cannot securely preserve the existing map, stop rather than rotate it. No event credential has been issued for Trip by this handoff. Canonical and scheduler gates stay closed during the current capabilities/offers-only phase. Later, with separate approval, read-only event test uses GET /api/v1/interop/booking-events?after=0&limit=50, verifies cursor pagination and provider identity; canonical stream validation must explicitly distinguish the legacy stream and canonical sequence band starting at 1000000000000. No automatic cursor resets or historical deletion. Trip BOOKING_EVENT_ENABLED remains OFF until its owner authorizes the isolated event testing window.

### Inventory and joint transaction window

Historical actual E1 proof, run 46808089945: R0801 25 units, R0802 6 units, rental stock 6, destination 66 quota 1 each on 2027-04-16 and 2027-04-17, restored. Stay dates 2027-04-16 to 2027-04-18 (exclusive checkout), rental same dates inclusive, Wisata separate single dates. These are candidate fixture dates, not a new availability guarantee. Query fresh offers on execution day; retain IDs, quantities and initial stock, do not reserve during read-only. Trip read-only checker selects execution day +14/+16 (Wisata single date). E1/E6 remaining provider cases stay queued while the joint read-only phase is in effect.

Window A: Trip operator finishes PR #74 review/merge, provides three booking-readonly fingerprints; provider owner activates fingerprint configuration only and checks all closed flags, then Trip runs the authenticated GET workflow. Collect statuses and offer fixture IDs, no signed offers or bearer credentials in group.

Window B (separate explicit authorization): event-reader setup and verification, followed by agreed synthetic E1–E6 acceptance window. Pin current source SHAs/deployment versions, dates and initial quantities, reserve distinct fixtures and agree stop conditions. Before a transaction case, confirm appropriate separate transaction-scoped credentials and all peers' actual capability readiness. E2–E5 and passed E1 API evidence are not automatically formal joint signoff; do not repeat completed provider regression cases simply because configuration changes.

Rollback: on failed read-only setup leave transaction flags OFF, stop tests, disable/expire only the new Trip digest and preserve existing provider credentials. On future paid acceptance stop further writes on unknown outcome; reconcile exact owned order using read/replay, cancel/refund by approved policy only when verified; restore stock and flags after terminal cleanup. Preserve bookings/journals/history. Record exact final deployed versions and counts. No production rollout or global provider outage. Scheduling is not agreed yet; obtain joint owner authorization and dates before the transaction window. 24-hour observation and final signoff remain pending.

## 2 December — Trip PR #74 merged

Verified PR #74 closed/merged, head f06ddfdafbee6d114136b815a9e9d8ee1e1c9e63. Provider closed-deployment artifact 15571266704 confirms all three candidate deployments and fingerprintsConfigured=false. Prepared public GET-only inventory preflight with no credentials or environment approval: checks actual anonymous capabilities 401, health/readiness, hotel R0801/R0802, motor stock and Wisata 66 quota for both +14/+16 checker dates and previous E1 fixture dates. This is a public availability snapshot, not authenticated acceptance, not a reservation. No transaction flag change or booking write requested. Ordinary expiry housekeeping may occur on GET. Authenticated tests still require three Trip fingerprints and owner coordination.

## Verified public inventory, 2 December 2026 11:52 WIB

[Public GET preflight 46812897308](https://github.com/FaridAzis/jogjatrans-service/actions/runs/46812897308) SUCCESS, artifact 15571282959, result PASS_PUBLIC_READONLY_PROBE. All three public health/readiness endpoints HTTP 200 and anonymous interop capabilities HTTP 401 UNAUTHORIZED. Both date windows fixturesAvailable=true. For 2026-12-16 to 2026-12-18: H08/R0801 remaining 25, R0802 remaining 6 (checkout exclusive); HONDA_BEAT remaining 6, simulated total IDR 210000 for inclusive 3-day rental, SCOOPY remaining 7 total IDR 255000; Wisata resource 66 quota 1 on each 2026-12-16 and 2026-12-17, total IDR 10000 each. Prior E1 fixture date window 2027-04-16 to 2027-04-18 also available. These are actual public availability snapshots, not reserved inventory or authenticated capabilities/offers evidence. Refresh before use. Trip PR #74 merged at 55ff9ee1b8978aba96e271130318093452af3d78, post-merge JogjaTrip validation 46812203619 SUCCESS. Authenticated acceptance run not yet verified (46811213474 skipped). Provider deployment 46810490916 remains valid. No further deployment or transaction required for this preflight. Next blocking input: three distinct Trip-generated SHA-256 fingerprints, approved staging configuration, then Trip owner executes main authenticated read-only workflow. No token values in this document. Remaining E1/E6 and formal joint acceptance unchanged.

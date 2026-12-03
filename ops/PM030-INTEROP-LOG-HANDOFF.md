# Interop log reader handoff — preparation only

## Scope
Rotate ONLY INTEROP_LOG_READ_TOKEN on isolated Stay/Trans/Wisata staging if existing values cannot be recovered through the authorized secret store. Never change booking, booking-event, peer-reader, transaction or production credentials. All transaction, canonical and synchronization gates stay closed outside their approved windows.

Recovery evidence: run 47123794788, artifact 15730328169. The three reader bindings exist; possession of their original values and actual authenticated GET are not yet verified. Original provisioning used independent random values and did not retain a plaintext handoff.

## Handoff gate (no token in chat, logs, commits or plaintext artifacts)
JogjaTrip operator supplies and confirms one native age public recipient (age1...). Keep private identity in their own secure storage. Confirm any existing log consumers and coordinate replacement; if original tokens are found, reuse rather than rotate. The helper pm030-interop-log-handoff.mjs creates independent random readers in memory and encrypts the three-name JSON for the confirmed recipient before any installation. Only encrypted ciphertext can be uploaded as an artifact. Test encryption/decryption with synthetic keys before the real protected run. Never display ciphertext decryption output in a shared terminal or chat. Recipient imports the three values into their authorized Worker secret store and confirms receipt.

## Sequence and guardrails
1. Preserve successful canonical closure and run E1/E6 against exact approved versions before rotating, or explicitly rebaseline the evidence gate to new independently verified closed versions. Do not overlap with any staging acceptance window; obtain separate approval.
2. Revalidate current active deployment identities, exact staging DB/service bindings, all flag and schedule states, and journal/cursor/transaction baselines. Do not use latest Worker settings as a substitute for active version bindings. Verify old reader consumers are not dependent on the replaced values.
3. Prepare encrypted handoff BEFORE changes; if encryption or recipient confirmation fails stop. For Workers, stage a new version with only log-reader change and compare all other bindings/flags/code identity before deploying. Do not use immediate secret put against a stale latest version. Preserve existing protected bindings. For Wisata, target only prj_zmCIx1f1ETAUPvtOL85tamzOsvTp and its dedicated staging alias; update only the named secret and redeploy reviewed closed source, never real production. Secret replacement requires a deployment and coordinated rollback plan; don't assume alias rollback restores secret-store metadata.
4. Call `verifyLogReaders(tokens)` with the newly installed readers in memory. Its fixed staging allowlist checks owned authentication, anonymous and unrelated-token denial and cursor progression. A zero-row response proves authentication only; the evidence records `NO_LOG_SAMPLE`. Afterwards verify GET /api/v1/interop/log (only own new credential, limit=1; redacted response metadata only), anonymous and unrelated token denial, correlation filter and pagination, health, journal/cursor preservation, unchanged transaction counts and closed flags. No log-write activation in this scope. If any gate fails, stop, retain evidence, reconcile exact runtime versions before further work.
5. Record immutable new closed deployment identities and artifact; only then update downstream exact-version gates. Separate approval for Worker-origin, log monitor or scheduler activation.

Mapping:
- Stay INTEROP_LOG_READ_TOKEN -> INTEROP_LOG_HOTEL_TOKEN
- Trans INTEROP_LOG_READ_TOKEN -> INTEROP_LOG_TRANSPORT_TOKEN
- Wisata INTEROP_LOG_READ_TOKEN -> INTEROP_LOG_WISATA_TOKEN

Current status: PREPARATION ONLY. No credential replacement, no runtime changes, no new authorization, no I6/production release.

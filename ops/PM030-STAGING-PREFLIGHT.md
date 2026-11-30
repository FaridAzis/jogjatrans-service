# Contract 0.3 — Cloudflare staging operator preflight
30 November 2026. Owner has authorized staging-only work, with no additional cost, production changes, or deletion. This branch adds a read-only diagnostic, not an automatic deployment workflow.
 
## Exact targets
- Stay candidate `0ef74c6ec777c2ffbe9d3d471e50e539f15086d6`, existing Worker `jogjastay-interop-02`, dedicated D1 `jogjastay-interop-02-demo-db`.
- Trans candidate `d3e2d885ed80a44401ecabc7b5244a55c7152c7f`, existing Worker `jogjatrans-interop-02`, dedicated D1 `jogjatrans-interop-02-demo-db`.
- Wisata staging only: https://jogjawisata-interop-staging.vercel.app (candidate 6d8885782750cec136302b8dbc8e17247b55a5f2).

## Run read-only preflight
From this branch, an authorized operator with existing environment credentials runs:
```sh
node ops/staging-preflight.mjs
```
The script only makes GET requests for the exact staging Worker settings, deployment/version and named D1 metadata. It emits a sanitized JSON evidence file; no raw credential, binding value, account ID, customer data, or DB rows. A false/missing result is a blocker, not permission to change a target. Version annotation is a provenance hint, not proof of deployed file integrity.

## Deployment gates
Use the existing Cloudflare staging pipeline only after verifying the protected GitHub environment and exact reviewed code. Never run the repository's ordinary Wrangler configuration remotely: both candidate root configs point to production. Do not run the historical staging pipeline unchanged: it pins older candidates and uses obsolete Wisata origins. Review the complete staging configuration and additive migrations before deployment. Stay has 20 numbered migration files; Trans has schema plus phase-specific migrations; remote migration history must be verified, not assumed. Keep new feature flags off, preserve existing secrets, do not create a fresh database or reset existing inventory. Verify all peer origins separately, pin build hashes, confirm the active deployment version and isolated bindings after deployment. No checkout, cancellation or refund acceptance until approved fixture inventory and credentials are verified. Maintain existing staging URLs. 

This preflight does not execute deployment, migrations, or transactions. Existing production and PM gates remain unchanged.

## Pinned source package
The `Prepare exact PM030 staging release packages (no credentials)` workflow runs local migration replay for both exact commits and publishes ZIPs, source hashes, migration checksums, and the read-only preflight. No Cloudflare authentication, remote database query, or deployment is executed by the packaging job. Root Wrangler files in the source archive target production and must never be used for remote staging deployment. The operator must verify the real staging database and generate isolated configuration before any deployment. This source package is not a built or deployed Worker artifact.

# Postis Foundation rollout

## Scope

Part of #1 (R12-F01–F40) and Part of #2 (R12-F41–F80). #50 tracks remaining product work. The shared base supplies storage, authorization, events and an activity view. Individual publishing workflows are registered separately.

## Database

Back up PostgreSQL first. Use Node 22.23.4 and pnpm 10.6.1. The installation uses the locked Prisma CLI. For a clean database run the following commands from the repository root.

```bash
pnpm install --frozen-lockfile
schema=libraries/nestjs-libraries/src/database/prisma/schema.prisma
pnpm exec prisma migrate deploy --schema "$schema"
pnpm exec prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel "$schema" --exit-code
```

A pre-Postis installation created with db push needs a baseline. Run the following **only** against a restored copy that has the legacy tables and no applied migration history. An empty diff must be independently confirmed before marking the baseline applied. Rehearse again on staging. Preserve any existing migration history and investigate mismatches instead of overwriting it.

```bash
git show 17d22cc7cb648656fc005c25beddd8a670450ce1:libraries/nestjs-libraries/src/database/prisma/schema.prisma > /tmp/postiz-baseline.prisma
pnpm exec prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel /tmp/postiz-baseline.prisma --exit-code
pnpm exec prisma migrate resolve --applied 20261218000000_postiz_baseline --schema "$schema"
pnpm exec prisma migrate deploy --schema "$schema"
pnpm exec prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel "$schema" --exit-code
```

The final migration adds uniqueness to tenant, feature and charged entity, tenant-aware child references and revision storage. Resolve duplicate charges or orphan children on a reviewed copy before rollout. Do not point the new code at experimental pre-release Postis rows lacking signed revision history. Quarantine those rows, recover the original signed source and re-import with new keys. Missing history fails verification. Pre-release encrypted data also needs an explicit controlled re-encryption step. Legacy public API credentials are separate.

## Configuration and access

- Keep `POSTIS_ENABLED_FEATURES` empty to leave the new routes and worker off. Supply only registered IDs as a comma-separated list. Set `NEXT_PUBLIC_POSTIS_ACTIVITY=true` at frontend build time to expose the sidebar and `/postis-prod`. Use the configured backend origin and allow only the intended frontend origin for key management.
- Configure `REDIS_URL` and separate high-entropy signing, audit and encryption secrets. Generate each with at least 32 random bytes in a secret manager. Never put them in browser variables. The audit key must remain available to verify the chain. Changing the signing key invalidates issued tokens.
- Set `POSTIS_DATA_KEY_VERSION` to a positive integer. When promoting version 2, move version 1 into `POSTIS_DATA_ENCRYPTION_KEY_V1` and install the new current `POSTIS_DATA_ENCRYPTION_KEY`. Keep previous keys until re-encryption and restore checks finish. Pass both tenant ID and stable entity ID to the cipher. Reject missing keys and malformed or old unversioned envelopes.
- `GET /api/v2/postis/access/session` exchanges existing authenticated workspace context for a short-lived bearer credential. Keep it in memory. The guard checks current membership, activated users, organizations and the lower of the token and live roles. `POST` and `DELETE` at `/api/v2/postis/access/api-key` rotate and revoke editor-scoped credentials for a current administrator from the configured frontend origin. Save the one-time value securely. The server stores only its digest.
- `GET /api/v2/postis/activity` returns up to 50 recent changes in enabled features. Subscribe with an authorized GET and `Accept: text/event-stream` at `/api/v2/postis/activity/{feature}/{entity}/stream`. Never put credentials into a URL. Disable buffering at the reverse proxy. Reconnect by requesting the current revision and ignore repeats. Streams end on deletion, loss of access or connection failure.

## Operations and adoption

The signed revision and charge commit together. A transaction-scoped tenant and feature lock serializes quota decisions. Revision delivery is at least once. A committed but unpublished revision is retried by the relay. Redis carries wake-ups only. Authorized readers fetch the latest version from PostgreSQL. The feed coalesces rapid transitions and is unsuitable as a payment or job execution log.

Monitor the age and count of unpublished revisions for enabled features, the number of open subscriptions, Redis latency and transaction contention. The current stream implementation uses a separate subscriber connection per live stream. Size connection budgets and exercise fan-out under the expected load before broad rollout. The Redis admission guard fails closed when capacity cannot be checked.

Feature owners should use the generated Prisma model and ledger delegates from one client. Await the Redis limiter and breaker, retire local degraded sets, supply encryption context, and consume verified repository records. The old single-event string formatter is retained for source compatibility only. Migrate each old controller to the live transport. Pass the guard first in controller tests. Do not grant a feature solely by setting an environment flag.

For recovery, pause new writes, disable the feature list, remove the UI flag and roll the application back. Keep the additive tables and keys. If a data restore is needed, restore the pre-change snapshot to an isolated database, validate tenant ownership and replay only reconciled events before cutover. Never reset a shared database.

## Release checks

Run `pnpm run verify:postis`, `pnpm exec tsc -p apps/frontend/tsconfig.json --noEmit --incremental false`, `pnpm exec tsc -p apps/sdk/tsconfig.json --noEmit` and `pnpm run build`. Run `pnpm run test:postis:integration` with disposable loopback PostgreSQL and Redis. The PostgreSQL database name must end in `_test`. The suite deploys migrations, verifies drift, installs a temporary rollback trigger and starts a real Nest HTTP listener. Use a dedicated database owner for this short-lived database. The CI workflow provisions both services. Keep integration evidence separate from the product-level checks in #83.

## Browser regression

After the integration command has migrated the disposable database, run `pnpm exec playwright install --only-shell chromium` and `pnpm run test:postis:browser` with the same loopback service URLs. For an existing local Chromium installation, set `POSTIS_TEST_CHROMIUM` to its absolute executable path instead of downloading a browser. The runner bundles the actual React activity component and starts Nest on a random local port. A signed, path-scoped test session establishes workspace context at the access endpoint. The normal activity API then receives a short-lived bearer credential. The test checks denial, empty state, subscription, live updates, deletion, workspace switching and revoked membership. It removes the test tenant and its records on exit. This focused test does not exercise the Postiz login page, external providers or the Temporal worker.

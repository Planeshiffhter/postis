# Postis Verification & 4-Layer Production Standard

## Canonical Local & CI Verification Commands

Run all commands from the repository root with locked dependencies:

```bash
pnpm install --frozen-lockfile
pnpm exec prettier --check .
ESLINT_USE_FLAT_CONFIG=true pnpm exec eslint --config eslint.config.mjs <changed-files>
pnpm exec tsc --noEmit -p apps/sdk/tsconfig.json
DATABASE_URL="postgresql://localhost:5432/postis" pnpm exec prisma validate --schema=libraries/nestjs-libraries/src/database/prisma/schema.prisma
pnpm exec jest --config jest.foundation.config.ts --json --outputFile=artifacts/foundation-test-report.json --detectOpenHandles
node scripts/ci/verify-pr-evidence.mjs --test-report artifacts/foundation-test-report.json
```

## Mandatory 4-Layer Vertical Completion Standard

Every feature in every 5-feature batch MUST be complete across all 4 layers before moving on:
1. **Layer 1 — Real Persistence & Schema**: Normalized Prisma models in `libraries/nestjs-libraries/src/database/prisma/schema.prisma` with composite `(tenant_id, ...)` indexes, optimistic `version` columns, and typed repository interfaces.
2. **Layer 2 — Production Domain Logic & Real Cryptography**: HMAC-SHA256 + `crypto.timingSafeEqual`, per-tenant degraded-mode isolation (`Set<string>`), optimistic locking (`expectedVersion` -> 409), server-measured latency, cascading deletes preventing resurrection, non-short-circuiting iteration, and immutable quota accounting.
3. **Layer 3 — Fail-Closed Authenticated API & RBAC**: All NestJS routes wired through `libraries/nestjs-libraries/src/security/postis-auth-guard.ts`. Never trust raw `x-tenant-id`, `x-actor-id`, `x-actor-roles`, or `x-actor-permissions` headers. Return `Cache-Control: no-store` on all error responses.
4. **Layer 4 — Accessible UI & Positive/Negative Regression Tests**: React/Next.js UI components under `apps/frontend/src/components/postis-prod/` with loading, empty, error, degraded, and active states + positive and negative Jest regression suites emitting verified JSON reports.

## Master Tracker Safety Rule

Never use `Closes #1`, `Fixes #1`, `Closes #2`, or `Fixes #2` on master tracking issues. Always reference `Part of #<ISSUE_NUM> (<FEATURE_IDs>)`.

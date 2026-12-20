# Postis Engineering Incidents & Permanent Controls

## INC-001: Volatile In-Memory-Only Prototypes Without Prisma Repository Wiring
- **Symptom**: Earlier rapid feature branches persisted records solely in process-local `Map` instances without wiring Prisma models or typed repository interfaces.
- **Why Missed**: Unit tests exercised only in-memory adapters; no 4-layer review checklist enforced DB repository wiring.
- **Permanent Control**: Layer 1 Prisma schema + typed repository interface requirement in `docs/engineering/verification.md` and `CODEOWNERS` enforcement.

## INC-002: Spoofable Raw Identity & Role Headers (`x-tenant-id`, `x-actor-id`, `x-actor-role`)
- **Symptom**: Controllers accepted raw `x-tenant-id`, `x-actor-id`, and `x-actor-role` HTTP headers directly without cryptographic bearer/API-key verification.
- **Why Missed**: Unit tests passed mock headers directly to controller methods without testing unauthenticated HTTP rejection.
- **Permanent Control**: Centralized fail-closed `libraries/nestjs-libraries/src/security/postis-auth-guard.ts` + static diff rejection in `scripts/ci/verify-pr-evidence.mjs`.

## INC-003: Global Degraded-Mode Singletons & Missing Optimistic Concurrency Control
- **Symptom**: A single boolean `upstreamAvailable` flag allowed one tenant's fault injection to degrade all tenants simultaneously; updates lacked `expectedVersion` 409 conflict checks.
- **Why Missed**: Single-tenant degraded tests did not assert cross-tenant health isolation.
- **Permanent Control**: Per-tenant `degradedTenants: Set<string>` isolation and `expectedVersion` optimistic locking enforced in Layer 2 regression tests.

## INC-004: Missing Frontend UI Components & Unverified Test Reports
- **Symptom**: Backend adapters shipped without corresponding accessible Next.js UI components or machine-verified JSON test reports.
- **Why Missed**: CI ran only lint/build without validating non-empty, zero-skip JSON test reports.
- **Permanent Control**: Two-job `.github/workflows/postis-verification-gate.yml` + `scripts/ci/verify-pr-evidence.mjs --test-report`.

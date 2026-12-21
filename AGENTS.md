# Postis Contributor & AI Agent Standing Rules (`AGENTS.md`)

1. **4-Layer Vertical Completion**: Every feature MUST ship with Layer 1 (Prisma schema + typed repository), Layer 2 (production domain logic + real HMAC-SHA256/AES-256-GCM crypto + per-tenant degraded isolation + optimistic locking), Layer 3 (fail-closed `PostisAuthGuard` API routes), and Layer 4 (accessible React/Next.js UI + positive/negative Jest regression tests).
2. **Zero Spoofable Headers**: Never trust raw `x-tenant-id`, `x-actor-id`, `x-actor-roles`, or `x-actor-permissions` headers in route handlers. Always authenticate through `libraries/nestjs-libraries/src/security/postis-auth-guard.ts`.
3. **Master Tracker Safety**: Always use `Part of #<ISSUE_NUM> (<FEATURE_IDs>)`. Never write `Closes #1`, `Fixes #1`, `Closes #2`, or `Fixes #2`.
4. **Fail-Closed CI Evidence**: Every PR must pass `scripts/ci/verify-pr-evidence.mjs` with zero skipped tests, zero lint warnings, zero type errors, and negative-case proof.
See `docs/engineering/verification.md` for canonical commands.

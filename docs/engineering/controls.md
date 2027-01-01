# Postis Automated Controls Inventory

| Control | Path | Enforcement Scope |
|---|---|---|
| Fail-closed PR evidence & diff validator | `scripts/ci/verify-pr-evidence.mjs` | PR body template, master-tracker safety, spoofable headers, FNV-1a/MD5 ban, skipped tests, JSON test report verification |
| Two-job GitHub Actions verification gate | `.github/workflows/postis-verification-gate.yml` | Policy check + Verification Gate (Prettier, ESLint, TypeScript, Prisma, Jest JSON reports) |
| Centralized fail-closed Auth & RBAC guard | `libraries/nestjs-libraries/src/security/postis-auth-guard.ts` | Signed Bearer/API-key auth, 401/403 enforcement, empty-role block, tenant header mismatch block, `Cache-Control: no-store` |
| Protected governance ownership | `CODEOWNERS` | Workflows, CI scripts, engineering docs, auth guard, contributor guides |
| Main branch ruleset installer | `ci/main-rules.json`, `ci/protect-main.sh` | Requires `Postis Policy` and `Postis Verification Gate` on latest commit SHA, blocks force-push/deletion |
| Standing governance issue installer | `ci/standing-guide-issue.md`, `ci/install-standing-guide.sh` | Pins standing verification rules on the repository |

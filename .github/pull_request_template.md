## Summary
Part of #<TRACKER_ISSUE_NUM> (<FEATURE_IDs>)

## Acceptance Evidence
| Requirement / Layer | Implementation Path | Positive & Negative Proof |
|---|---|---|
| Layer 1: Persistence & Schema | | |
| Layer 2: Domain Logic & Real Crypto | | |
| Layer 3: Fail-Closed Auth & RBAC API | | |
| Layer 4: Accessible UI & Tests | | |

## Negative-Case / Before-Fix Proof
- Document concrete negative tests (401 on spoofed headers, 403 on tenant mismatch/viewer write, 409 on stale version, tamper detection, non-resurrection after delete).

## Exact Verification Commands & Observed Outputs
```bash
# Paste exact commands and observed outputs
```

## Verification Checklist
- [ ] All 4 vertical layers implemented (Persistence, Domain/Crypto, Fail-Closed API, Accessible UI)
- [ ] Zero spoofable raw identity/role headers trusted in route handlers
- [ ] Real cryptography only (HMAC-SHA256 / AES-256-GCM / timingSafeEqual; zero FNV-1a/MD5)
- [ ] Formatter and linter pass with 0 errors and 0 warnings
- [ ] Strict TypeScript check passes with 0 errors
- [ ] Prisma schema formatted and validated
- [ ] Positive and negative test suites pass (0 failed, 0 skipped) with JSON report verified
- [ ] Master tracker safety verified (`Part of #1` / `Part of #2`, never `Closes`/`Fixes`)

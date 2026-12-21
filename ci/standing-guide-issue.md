# Standing Engineering & Verification Governance Guide

All PRs targeting `main` on `Planeshiffhter/postis` must satisfy `docs/engineering/verification.md`:
- Complete all 4 vertical layers (Prisma Persistence, Domain Logic & Real Crypto, Fail-Closed `PostisAuthGuard` API, Accessible UI + Positive/Negative Regression Tests).
- Pass both required status checks: `Postis Policy` and `Postis Verification Gate`.
- Never use `Closes #1`, `Fixes #1`, `Closes #2`, or `Fixes #2` on master roadmap trackers — always use `Part of #<ISSUE_NUM> (<FEATURE_IDs>)`.

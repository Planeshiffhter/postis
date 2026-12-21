# Contributing to Postis

All human and automated contributors must follow `AGENTS.md` and `docs/engineering/verification.md`.

## Pull Request Requirements
- Complete all 4 vertical layers (Persistence, Domain/Crypto, Fail-Closed Auth API, Accessible UI + Positive/Negative Tests).
- Use `.github/pull_request_template.md` and include exact verification commands, observed outputs, and negative-case proof.
- Reference master tracking issues with `Part of #1` or `Part of #2` — never `Closes` or `Fixes`.
- Keep incomplete PRs in Draft until `Postis Policy` and `Postis Verification Gate` pass with 0 errors and 0 skipped tests.

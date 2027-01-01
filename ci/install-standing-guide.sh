#!/usr/bin/env bash
set -euo pipefail
REPO="${1:-Planeshiffhter/postis}"
TITLE="Standing Engineering & Verification Governance Guide"
EXISTING=$(gh issue list --repo "${REPO}" --search "${TITLE} in:title" --json number --jq '.[0].number // empty')
if [ -n "${EXISTING}" ]; then
  gh issue edit "${EXISTING}" --repo "${REPO}" --body-file ci/standing-guide-issue.md
  echo "Updated standing governance issue #${EXISTING}"
else
  URL=$(gh issue create --repo "${REPO}" --title "${TITLE}" --body-file ci/standing-guide-issue.md)
  echo "Created standing governance issue: ${URL}"
fi

#!/usr/bin/env bash
set -euo pipefail
REPO="${1:-Planeshiffhter/postis}"
echo "Installing main branch ruleset on ${REPO}..."
gh api --method POST "/repos/${REPO}/rulesets" --input ci/main-rules.json
echo "Installed rulesets:"
gh api "/repos/${REPO}/rulesets" --jq '.[].name'

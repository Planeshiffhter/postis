#!/usr/bin/env bash
set -euo pipefail
paths=(libraries/nestjs-libraries/src/security/postis-*.ts libraries/nestjs-libraries/src/prod apps/backend/src/api/routes/prod-* apps/frontend/src/components/postis-prod 'apps/frontend/src/app/(app)/(site)/postis-prod' tests/ci tests/security tests/foundation tests/integration tests/browser)
if [[ -d tests/pr80 ]]; then paths+=(tests/pr80); fi
pnpm exec prettier --check "${paths[@]}" jest.foundation.config.ts jest.integration.config.ts tsconfig.foundation.json
pnpm exec eslint --config eslint.config.mjs --max-warnings=0 "${paths[@]}"
pnpm exec prisma validate --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma
pnpm exec tsc -p tsconfig.foundation.json
report=$(mktemp)
trap 'rm -f "$report"' EXIT
pnpm exec jest --config jest.foundation.config.ts --runInBand --detectOpenHandles --json --outputFile="$report"
node scripts/ci/verify-pr-evidence.mjs --test-report "$report"

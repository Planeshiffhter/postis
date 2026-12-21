#!/usr/bin/env bash
set -euo pipefail
node scripts/ci/check-test-services.mjs
schema=libraries/nestjs-libraries/src/database/prisma/schema.prisma
pnpm exec prisma migrate deploy --schema "$schema"
pnpm exec prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel "$schema" --exit-code
report=$(mktemp)
trap 'rm -f "$report"' EXIT
pnpm exec jest --config jest.integration.config.ts --runInBand --detectOpenHandles --json --outputFile="$report"
node scripts/ci/verify-pr-evidence.mjs --test-report "$report"

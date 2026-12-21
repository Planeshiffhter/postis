#!/usr/bin/env node
import fs from 'node:fs';
import process from 'node:process';

export function validatePrBody(body) {
  const errors = [];
  if (!body || !body.trim()) {
    return ['PR body is empty'];
  }
  const requiredSections = [
    '## Acceptance Evidence',
    '## Negative-Case / Before-Fix Proof',
    '## Exact Verification Commands & Observed Outputs',
    '## Verification Checklist',
  ];
  for (const section of requiredSections) {
    if (!body.includes(section)) {
      errors.push(`Missing required PR section: ${section}`);
    }
  }
  if (/\b(?:closes|fixes|resolves)\s+#(?:1|2)\b/i.test(body)) {
    errors.push(
      'Forbidden auto-close keyword targeting master tracker (#1/#2); use "Part of #<N>"',
    );
  }
  if (/^\s*-\s*\[\s\]/m.test(body)) {
    errors.push('PR verification checklist contains unchecked items');
  }
  const negMatch = body.split('## Negative-Case / Before-Fix Proof')[1] ?? '';
  const negSection = negMatch.split('## Exact Verification Commands')[0] ?? '';
  if (negSection.trim().length < 20) {
    errors.push('Negative-Case / Before-Fix Proof section is missing concrete details');
  }
  return errors;
}

export function validateDiff(diffText) {
  const errors = [];
  if (!diffText) {
    return errors;
  }
  let currentFile = '';
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6).trim();
      continue;
    }
    if (!line.startsWith('+') || line.startsWith('+++')) {
      continue;
    }
    const added = line.slice(1);
    const isTestFile =
      /\.(spec|test)\.(ts|tsx|js|mjs)$/.test(currentFile) ||
      currentFile.includes('verify-pr-evidence');

    if (/\b(?:it|test|describe)\.(?:skip|only)\s*\(/.test(added) && !currentFile.includes('verify-pr-evidence')) {
      errors.push(`Skipped or focused test detected in ${currentFile}: ${added.trim()}`);
    }
    if (
      currentFile.startsWith('.github/workflows/') &&
      /continue-on-error:\s*true/.test(added)
    ) {
      errors.push(`continue-on-error: true is forbidden in required workflow ${currentFile}`);
    }
    if (!isTestFile && /\b(?:TODO|FIXME)\b/.test(added)) {
      errors.push(`Unresolved TODO/FIXME in ${currentFile}: ${added.trim()}`);
    }
    if (
      !isTestFile &&
      /\.controller\.ts$/.test(currentFile) &&
      /@Headers\(\s*['"](?:x-actor-roles?|x-actor-permissions?|x-tenant-id|x-actor-id)['"]\s*\)/i.test(
        added,
      )
    ) {
      errors.push(
        `Spoofable raw identity/role header decorator in route controller ${currentFile}: ${added.trim()}`,
      );
    }
    if (
      !isTestFile &&
      /\b(?:fnv1a|2166136261)\b|createHash\(\s*['"]md5['"]\s*\)/i.test(added)
    ) {
      errors.push(
        `Non-cryptographic placeholder hash (FNV-1a/MD5) forbidden in ${currentFile}`,
      );
    }
  }
  return errors;
}

export function validateTestReport(report) {
  const errors = [];
  if (!report || typeof report !== 'object') {
    return ['Test report JSON is missing or invalid'];
  }
  const total = Number(report.numTotalTests ?? 0);
  const passed = Number(report.numPassedTests ?? 0);
  const failed = Number(report.numFailedTests ?? 0);
  const pending = Number(report.numPendingTests ?? 0);
  const todo = Number(report.numTodoTests ?? 0);
  if (total <= 0) {
    errors.push('Test report has 0 total tests');
  }
  if (failed > 0 || report.success === false) {
    errors.push(`Test report has failing tests (failed=${failed})`);
  }
  if (pending > 0 || todo > 0) {
    errors.push(`Test report has skipped/pending tests (pending=${pending}, todo=${todo})`);
  }
  if (passed !== total) {
    errors.push(`Not all tests passed (passed=${passed}, total=${total})`);
  }
  return errors;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--pr-body' && argv[i + 1]) {
      args.prBody = argv[++i];
    } else if (argv[i] === '--diff' && argv[i + 1]) {
      args.diff = argv[++i];
    } else if (argv[i] === '--test-report' && argv[i + 1]) {
      args.testReport = argv[++i];
    }
  }
  return args;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const allErrors = [];
  if (!args.prBody && !args.diff && !args.testReport) {
    allErrors.push('At least one of --pr-body, --diff, or --test-report is required');
  }
  if (args.prBody) {
    allErrors.push(...validatePrBody(fs.readFileSync(args.prBody, 'utf8')));
  }
  if (args.diff) {
    allErrors.push(...validateDiff(fs.readFileSync(args.diff, 'utf8')));
  }
  if (args.testReport) {
    const parsed = JSON.parse(fs.readFileSync(args.testReport, 'utf8'));
    allErrors.push(...validateTestReport(parsed));
  }
  if (allErrors.length > 0) {
    for (const err of allErrors) {
      console.error(`FAIL: ${err}`);
    }
    process.exit(1);
  }
  console.log('PASSED: PR evidence, diff policy, and test report verified.');
}

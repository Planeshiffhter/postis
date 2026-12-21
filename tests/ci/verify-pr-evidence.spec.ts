import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRIPT = path.resolve(
  __dirname,
  '../../scripts/ci/verify-pr-evidence.mjs'
);

function runValidator(args: string[]): { ok: boolean; output: string } {
  try {
    const out = execFileSync(process.execPath, [SCRIPT, ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { ok: true, output: out };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string };
    return { ok: false, output: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

describe('scripts/ci/verify-pr-evidence.mjs (Fail-Closed CI Validator)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'postis-ci-test-'));

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const validBody = `
## Summary
Part of #1 (R12-F01)

## Acceptance Evidence
| Layer | Path | Proof |
|---|---|---|
| All 4 | src/ | verified |

## Negative-Case / Before-Fix Proof
- Verified 401 on spoofed headers and 403 on cross-tenant mismatch.

## Exact Verification Commands & Observed Outputs
\`\`\`bash
pnpm exec jest --config jest.foundation.config.ts
\`\`\`

## Verification Checklist
- [x] All 4 vertical layers implemented
- [x] Zero spoofable raw headers
`;

  it('passes valid PR body, clean diff, and 100% passing JSON test report', () => {
    const bodyFile = path.join(tmpDir, 'valid-body.md');
    const diffFile = path.join(tmpDir, 'valid.diff');
    const reportFile = path.join(tmpDir, 'valid-report.json');
    fs.writeFileSync(bodyFile, validBody);
    fs.writeFileSync(
      diffFile,
      '+++ b/apps/backend/src/api/routes/safe.controller.ts\n+const principal = this.authGuard.authorize(req, "editor");\n'
    );
    fs.writeFileSync(
      reportFile,
      JSON.stringify({
        success: true,
        numTotalTests: 10,
        numPassedTests: 10,
        numFailedTests: 0,
        numPendingTests: 0,
        numTodoTests: 0,
      })
    );
    const res = runValidator([
      '--pr-body',
      bodyFile,
      '--diff',
      diffFile,
      '--test-report',
      reportFile,
    ]);
    expect(res.ok).toBe(true);
    expect(res.output).toContain('PASSED');
  });

  it('rejects auto-close keywords targeting master tracker #1 or #2', () => {
    const f = path.join(tmpDir, 'bad-close.md');
    fs.writeFileSync(f, validBody.replace('Part of #1', 'Closes #1'));
    const res = runValidator(['--pr-body', f]);
    expect(res.ok).toBe(false);
    expect(res.output).toContain('Forbidden auto-close keyword');
  });

  it('rejects unchecked checklist items and missing sections', () => {
    const f = path.join(tmpDir, 'unchecked.md');
    fs.writeFileSync(f, validBody.replace('- [x] All 4', '- [ ] All 4'));
    const res = runValidator(['--pr-body', f]);
    expect(res.ok).toBe(false);
    expect(res.output).toContain('unchecked items');
  });

  it('rejects spoofable raw identity/role headers in route controllers', () => {
    const f = path.join(tmpDir, 'spoof.diff');
    fs.writeFileSync(
      f,
      "+++ b/apps/backend/src/api/routes/foo.controller.ts\n+@Headers('x-actor-role') role?: string,\n"
    );
    const res = runValidator(['--diff', f]);
    expect(res.ok).toBe(false);
    expect(res.output).toContain('Spoofable raw identity/role header');
  });

  it('rejects FNV-1a/MD5 placeholder hashes, skipped tests, and continue-on-error in workflows', () => {
    const f = path.join(tmpDir, 'bad.diff');
    fs.writeFileSync(
      f,
      [
        '+++ b/libraries/nestjs-libraries/src/core/bad.ts',
        "+const h = createHash('md5').update('x').digest('hex');",
        '+++ b/tests/bad.spec.ts',
        "+it.skip('hidden failure', () => {});",
        '+++ b/.github/workflows/postis-verification-gate.yml',
        '+      continue-on-error: true',
      ].join('\n')
    );
    const res = runValidator(['--diff', f]);
    expect(res.ok).toBe(false);
    expect(res.output).toContain('Non-cryptographic placeholder hash');
    expect(res.output).toContain('Skipped or focused test');
    expect(res.output).toContain('continue-on-error: true');
  });

  it('rejects empty, failing, or skipped JSON test reports', () => {
    const emptyFile = path.join(tmpDir, 'empty.json');
    fs.writeFileSync(
      emptyFile,
      JSON.stringify({
        success: true,
        numTotalTests: 0,
        numPassedTests: 0,
        numFailedTests: 0,
        numPendingTests: 0,
      })
    );
    expect(runValidator(['--test-report', emptyFile]).ok).toBe(false);

    const skippedFile = path.join(tmpDir, 'skipped.json');
    fs.writeFileSync(
      skippedFile,
      JSON.stringify({
        success: true,
        numTotalTests: 5,
        numPassedTests: 4,
        numFailedTests: 0,
        numPendingTests: 1,
      })
    );
    expect(runValidator(['--test-report', skippedFile]).ok).toBe(false);
  });
});

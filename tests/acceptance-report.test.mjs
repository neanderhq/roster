import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
test('acceptance report keeps backslashes and repeated pipes inside one scenario cell', () => {
  const root = mkdtempSync(join(tmpdir(), 'roster-report-escaping-'));
  try {
    mkdirSync(join(root, 'docs'));
    mkdirSync(join(root, 'test-results/acceptance'), { recursive: true });
    writeFileSync(join(root, 'test-results/acceptance/playwright.json'), JSON.stringify({ suites: [{ specs: [{
      title: String.raw`path\name | First \| Second`, file: 'tests/acceptance/gate-a-access.spec.ts',
      tests: [{ results: [{ status: 'passed' }] }],
    }] }] }));
    execFileSync(process.execPath, ['--import', require.resolve('tsx'), fileURLToPath(new URL('../scripts/acceptance-report.ts', import.meta.url))], {
      cwd: root, env: { ...process.env, GITHUB_SHA: 'a'.repeat(40) }, stdio: 'pipe',
    });
    const report = readFileSync(join(root, 'docs/ACCEPTANCE-REPORT.md'), 'utf8');
    assert.ok(report.includes(String.raw`| path\\name \| First \\\| Second | pass |`));
    assert.ok(report.includes('1 of 1 scenarios passed.'));
    assert.ok(report.includes('Real Neander-managed SES delivery and scheduled callbacks require a separate published-app qualification.'));
    assert.ok(!report.includes('Sent by hand through Resend'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

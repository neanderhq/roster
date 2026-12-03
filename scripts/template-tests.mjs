// Adapt the verifier's disposable DATABASE_URL to the existing database suite.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
assert.ok(process.env.DATABASE_URL, 'The template verifier must supply its disposable DATABASE_URL');
const result = spawnSync('pnpm', ['test:db'], {
  stdio: 'inherit', env: { ...process.env, TEST_DATABASE_URL: process.env.DATABASE_URL },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

// Runs the Playwright E2E suite against the already built production image.
// Each run starts a fresh container with the env passed through --env flags and always
// removes it afterwards. Usage: node scripts/e2e-container.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { freePort, waitReady } from './test-server.mjs';

const image = process.env.NEANDER_TEMPLATE_IMAGE || 'neander-app-starter:ci';

/** Starts the image, runs `playwright test` against it, then removes the container. */
async function runSuite({ label, env, testEnv }) {
  const name = 'roster-e2e-' + randomUUID();
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const envFlags = Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
  const network = process.platform === 'linux'
    ? ['--network', 'host', '--env', `PORT=${port}`]
    : ['--publish', `127.0.0.1:${port}:8080`];
  try {
    execFileSync('docker', ['run', '--detach', '--name', name, ...network, ...envFlags, image], { stdio: 'pipe' });
    await waitReady(origin);
    console.log(`\n== E2E: ${label} (${origin}) ==`);
    const result = spawnSync('pnpm', ['exec', 'playwright', 'test'], {
      stdio: 'inherit',
      env: { ...process.env, E2E_BASE_URL: origin, ...testEnv },
    });
    if (result.status !== 0) throw new Error(`E2E failed: ${label}`);
  } finally {
    const removed = spawnSync('docker', ['rm', '--force', name], { stdio: 'pipe' });
    if (removed.status !== 0) throw new Error('Container cleanup failed: ' + name);
  }
}

await runSuite({ label: 'dev UI enabled', env: { ENABLE_DEV_UI: '1' }, testEnv: { E2E_DEV_UI: '1' } });
await runSuite({ label: 'production defaults', env: {}, testEnv: { E2E_DEV_UI: '0' } });
console.log('\nPASS: E2E suites');

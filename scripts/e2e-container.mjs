// Runs the Playwright E2E suite against the already built production image.
// Each run starts a fresh container with the env passed through --env flags and always
// removes it afterwards. Usage: node scripts/e2e-container.mjs [--acceptance]
// --acceptance runs only the 100-person acceptance suite (gates A-F) against a seeded database;
// --timings runs only scripts/measure-timings.ts against it (and restarts it for cold runs).
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { freePort, waitReady } from './test-server.mjs';

const image = process.env.NEANDER_TEMPLATE_IMAGE || 'neander-app-starter:ci';
const acceptance = process.argv.includes('--acceptance');
const timings = process.argv.includes('--timings');

/** Starts a throwaway PostgreSQL container and returns the owner URL for the host and for the app container. */
async function startPostgres() {
  const name = 'roster-e2e-pg-' + randomUUID();
  const port = await freePort();
  execFileSync('docker', ['run', '--detach', '--rm', '--name', name, '--env', 'POSTGRES_USER=roster_owner',
    '--env', 'POSTGRES_PASSWORD=e2e-only', '--env', 'POSTGRES_DB=roster', '--publish', `127.0.0.1:${port}:5432`, 'docker.io/library/postgres:17-alpine'], { stdio: 'pipe' });
  for (let attempt = 0; attempt < 60; attempt++) {
    // Over TCP: during first-start initialisation the image runs a socket-only server that
    // answers pg_isready on the socket and then restarts.
    const ready = spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'roster_owner', '-d', 'roster'], { stdio: 'pipe' });
    if (ready.status === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const host = process.platform === 'linux' ? '127.0.0.1' : 'host.docker.internal';
  return {
    hostUrl: `postgresql://roster_owner:e2e-only@127.0.0.1:${port}/roster`,
    containerUrl: `postgresql://roster_owner:e2e-only@${host}:${port}/roster`,
    stop: () => spawnSync('docker', ['rm', '--force', name], { stdio: 'pipe' }),
  };
}

/** Starts the image, runs `playwright test` against it, then removes the container. */
/**
 * The first sign-in and dashboard render compile routes and hash a password, which takes
 * several seconds on a busy machine. Doing it once here keeps the first tests of the first
 * workers from timing out on a cold container. Uses a client address no test uses.
 */
async function warmUp(origin) {
  const headers = { 'content-type': 'application/json', origin, 'x-forwarded-for': '198.51.100.250' };
  await fetch(`${origin}/sign-in`);
  const signIn = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email: 'hana@roster.test', password: 'Roster-Test-Password-1' }),
  });
  const cookie = signIn.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  for (const path of ['/', '/leave', '/approvals', '/calendar', '/admin/leave', '/admin/audit', '/admin/email', '/admin/exports', '/admin/staff', '/directory']) {
    await fetch(`${origin}${path}`, { headers: { cookie, 'x-forwarded-for': '198.51.100.250' } });
  }
}

async function runSuite({ label, env, testEnv, database = null, port: fixedPort = null, command = ['exec', 'playwright', 'test'], beforeTests = null }) {
  const name = 'roster-e2e-' + randomUUID();
  const port = fixedPort ?? await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const resolvedEnv = typeof env === 'function' ? env(origin) : env;
  const envFlags = Object.entries(resolvedEnv).flatMap(([key, value]) => ['--env', `${key}=${value}`]);
  const network = process.platform === 'linux'
    ? ['--network', 'host', '--env', `PORT=${port}`]
    : ['--publish', `127.0.0.1:${port}:8080`];
  try {
    execFileSync('docker', ['run', '--detach', '--name', name, ...network, ...envFlags, image], { stdio: 'pipe' });
    await waitReady(origin);
    // The image never migrates at start, and it has no tsx to do it with, so the schema is
    // applied from the host; the synthetic company is loaded afterwards.
    if (database) {
      const migrated = spawnSync('pnpm', ['db:migrate'], {
        stdio: 'inherit',
        env: { ...process.env, MIGRATION_DATABASE_URL: database.hostUrl, DATABASE_URL: database.hostUrl, NODE_ENV: 'development' },
      });
      if (migrated.status !== 0) throw new Error('Migration failed: ' + label);
      const seeded = spawnSync('pnpm', ['db:seed', '--profile', 'acceptance'], {
        stdio: 'inherit',
        env: { ...process.env, MIGRATION_DATABASE_URL: database.hostUrl, DATABASE_URL: database.hostUrl, NODE_ENV: 'development' },
      });
      if (seeded.status !== 0) throw new Error('Seeding failed: ' + label);
    }
    if (database) await warmUp(origin);
    if (beforeTests) beforeTests(name);
    console.log(`\n== E2E: ${label} (${origin}) ==`);
    const result = spawnSync('pnpm', command, {
      stdio: 'inherit',
      env: { ...process.env, E2E_BASE_URL: origin, ...testEnv },
    });
    if (result.status !== 0) {
      // The app's own log usually explains a failing journey.
      spawnSync('docker', ['logs', '--tail', '40', name], { stdio: 'inherit' });
      throw new Error(`E2E failed: ${label}`);
    }
  } finally {
    const removed = spawnSync('docker', ['rm', '--force', name], { stdio: 'pipe' });
    if (removed.status !== 0) throw new Error('Container cleanup failed: ' + name);
  }
}

if (!acceptance && !timings) {
  await runSuite({ label: 'dev UI enabled', env: { ENABLE_DEV_UI: '1' }, testEnv: { E2E_DEV_UI: '1' } });
  await runSuite({ label: 'production defaults', env: {}, testEnv: { E2E_DEV_UI: '0' } });
}

// Sign-in, invitations and recovery need a database, a fake mail transport and a local origin.
const postgres = await startPostgres();
try {
  const authPort = await freePort();
  await runSuite({
    label: 'auth with database',
    port: authPort,
    database: postgres,
    env: (origin) => ({
      DATABASE_URL: postgres.containerUrl,
      MIGRATION_DATABASE_URL: 'invalid-migration-only-url',
      APP_URL: origin,
      BETTER_AUTH_SECRET: 'e2e-secret-e2e-secret-e2e-secret-123',
      EMAIL_TRANSPORT: 'fake',
      ROSTER_ALLOW_FIXED_CLOCK: '1',
      ROSTER_FIXED_NOW: '2027-02-01T09:00:00Z',
    }),
    testEnv: acceptance || timings
      ? { E2E_DATABASE_URL: postgres.hostUrl, E2E_ACTION_MANIFEST: 'test-results/acceptance/actions.json' }
      : { E2E_DEV_UI: '0', E2E_AUTH: '1' },
    ...(acceptance && {
      label: 'acceptance gates A-F',
      command: ['exec', 'playwright', 'test', '-c', 'playwright.acceptance.config.ts'],
      // Gate A posts every Server Action directly; their ids come from the built image.
      beforeTests: (name) => {
        mkdirSync('test-results/acceptance', { recursive: true });
        execFileSync('docker', ['cp', `${name}:/app/.next/server/server-reference-manifest.json`, 'test-results/acceptance/actions.json'], { stdio: 'pipe' });
      },
    }),
    ...(timings && {
      label: 'timings',
      command: ['exec', 'tsx', 'scripts/measure-timings.ts'],
      beforeTests: (name) => {
        process.env.E2E_CONTAINER = name;
      },
    }),
  });
  if (acceptance) {
    // Gates D and F (email) run through the services against throwaway databases on the same server.
    const vitest = spawnSync('pnpm', ['exec', 'vitest', 'run', '--project', 'acceptance', '--reporter=default', '--reporter=json', '--outputFile.json=test-results/acceptance/vitest.json'], {
      stdio: 'inherit',
      env: { ...process.env, TEST_DATABASE_URL: postgres.hostUrl },
    });
    if (vitest.status !== 0) throw new Error('Acceptance (Vitest) failed');
  }
} finally {
  postgres.stop();
}
console.log(acceptance ? '\nPASS: acceptance suite' : timings ? '\nDONE: test-results/timings.json' : '\nPASS: E2E suites');

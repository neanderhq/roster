import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import { Client } from 'pg';
import { freePort, waitReady } from './test-server.mjs';
import { startAuthEmulator } from './test-native-auth.mjs';
import { readPublisherLink, startPublisherFixture } from './publisher-fixture.mjs';

const exec = promisify(execFile);
const databaseUrl = new URL(process.env.TEST_PUBLISHER_DATABASE_URL ?? '');
assert.match(databaseUrl.protocol, /^postgres(?:ql)?:$/);
assert.equal(databaseUrl.hostname, '127.0.0.1', 'Use a disposable local PostgreSQL database');
assert.match(databaseUrl.pathname, /^\/roster_publisher_\w+$/);
const database = new Client({ connectionString: databaseUrl.href });
await database.connect();
let emulator, publisher, browser, app;
const port = process.env.ROSTER_TEST_PORT || await freePort();
const origin = `http://127.0.0.1:${port}`;
const publisherEmail = 'roster-publisher@example.test';
const otherEmail = 'another-person@example.test';
const password = 'Fictional-Roster-publisher-password';
const samplePassword = 'Fictional-Roster-sample-password';
const sample = process.argv.includes('--sample');
const capturePath = 'test-results/publisher';

async function stopApp() {
  if (app?.exitCode === null && app.signalCode === null) {
    app.kill();
    await once(app, 'exit');
  }
}

try {
  const tables = await database.query("SELECT 1 FROM pg_tables WHERE schemaname = 'public'");
  assert.equal(tables.rowCount, 0, 'Use a new empty fixture database for each run');
  emulator = await startAuthEmulator();
  Object.assign(process.env, emulator.environment);
  publisher = await startPublisherFixture();
  const env = { ...process.env, ...emulator.environment, DATABASE_URL: databaseUrl.href,
    MIGRATION_DATABASE_URL: databaseUrl.href, APP_URL: origin, HOSTNAME: '127.0.0.1', PORT: String(port),
    BETTER_AUTH_SECRET: 'fictional-roster-qa-session-32-characters',
    EMAIL_TRANSPORT: 'fake', ROSTER_FIXED_NOW: '2026-12-11T12:00:00Z', ROSTER_ALLOW_FIXED_CLOCK: '1',
    NEANDER_AUTH_FIRST_PUBLISHER_URL: publisher.url };
  await exec('pnpm', ['db:migrate'], { env });
  await exec('pnpm', ['template:seed', '--initial-publish'], { env });
  const initial = await database.query('SELECT id FROM "user"');
  assert.equal(initial.rowCount, 0, 'First publish leaves account creation to the publisher');
  if (sample) await exec('pnpm', ['template:seed'], { env: { ...env, DEMO_PASSWORD: samplePassword } });
  const start = async () => {
    app = spawn(process.execPath, ['.next/standalone/server.js'], { env, stdio: 'inherit' });
    await waitReady(origin, () => app.exitCode !== null);
  };
  await start();
  if (process.argv.includes('--serve')) {
    publisher.setEmail(publisherEmail);
    console.log('REVIEW READY', origin, emulator.environment.NEANDER_AUTH_PROJECT_ID,
      emulator.environment.NEANDER_AUTH_TENANT_ID, emulator.environment.FIREBASE_AUTH_EMULATOR_HOST, publisherEmail);
    await Promise.race([once(process, 'SIGINT'), once(process, 'SIGTERM')]);
    process.exitCode = 0;
  } else {
    const post = (body, requestOrigin = origin) => fetch(`${origin}/api/publisher-setup`, {
      method: 'POST', headers: { origin: requestOrigin, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const linkRequest = { action: 'send-link', email: publisherEmail };
    assert.equal((await post(linkRequest, 'https://wrong-origin.example.test')).status, 403);
    assert.equal((await post(linkRequest)).status, 409, 'Missing publisher identity prevents setup');
    publisher.setEmail(publisherEmail);
    const other = await post({ ...linkRequest, email: otherEmail });
    assert.equal(other.status, 200);
    assert.equal(await readPublisherLink(otherEmail), undefined);
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(origin + '/sign-in');
    await page.getByRole('link', { name: 'Set up Neander Employee Directory & Leave' }).click();
    await page.waitForURL('**/setup');
    await page.getByRole('heading', { level: 1, name: 'Set up' }).waitFor();
    await page.getByLabel('Email').fill(publisherEmail);
    await page.getByRole('button', { name: 'Send sign-in link' }).click();
    const status = page.getByRole('status').filter({ hasText: 'receive a sign-in link' });
    await status.waitFor();
    assert.equal(await status.textContent(), (await other.json()).message);
    const link = await readPublisherLink(publisherEmail);
    assert.ok(link?.oobCode);
    const input = { name: 'Morgan Publisher', email: publisherEmail, password, code: link.oobCode };
    assert.equal((await post({ ...input, email: otherEmail })).status, 403);
    assert.equal((await post({ ...input, code: 'unverified-code' })).status, 401);
    const responses = await Promise.all([post(input), post(input)]);
    assert.deepEqual(responses.map((result) => result.status).sort(), [201, 409]);
    assert.equal((await post(input)).status, 409);
    const owners = await database.query('SELECT email, role, email_verified AS "emailVerified" FROM "user" WHERE email = $1', [publisherEmail]);
    assert.deepEqual(owners.rows, [{ email: publisherEmail, role: 'hr_admin', emailVerified: true }]);

    const signIn = async (email, secret) => {
      await page.context().clearCookies();
      await page.goto(origin + '/sign-in');
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(secret);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.waitForURL((url) => url.pathname !== '/sign-in');
      await page.goto(origin + '/directory');
      await page.getByRole('heading', { name: 'Directory', level: 1 }).waitFor();
    };
    await signIn(publisherEmail, password);
    await page.getByRole('button', { name: 'Invite person' }).click();
    const invite = page.getByRole('dialog', { name: 'Invite person' });
    await invite.getByLabel('Name', { exact: true }).fill('Taylor Fixture');
    await invite.getByLabel('Email', { exact: true }).fill('taylor@example.test');
    await invite.getByRole('button', { name: 'Send invitation' }).click();
    await page.getByRole('link', { name: 'Taylor Fixture' }).waitFor();
    await mkdir(capturePath, { recursive: true });
    await page.screenshot({ path: `${capturePath}/${sample ? 'upgraded' : 'fresh'}-staff.png`, fullPage: true });
    if (sample) await signIn('hana@roster.test', samplePassword);
    await stopApp();
    await start();
    await signIn(publisherEmail, password);
    await page.getByRole('link', { name: 'Taylor Fixture' }).waitFor();
    console.log(`PASS: ${sample ? 'existing sample access preserved' : 'fresh database'}; verified publisher and staff invitation persist after restart`);
  }
} finally {
  await browser?.close();
  await stopApp();
  await publisher?.close();
  await emulator?.close();
  await database.end();
}

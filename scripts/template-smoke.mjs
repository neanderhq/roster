// Exercise the shared verifier's exact image and already initialized disposable database.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { Client } from 'pg';
import { freePort, waitReady } from './test-server.mjs';
const image = process.env.NEANDER_TEMPLATE_IMAGE;
const database = process.env.DATABASE_URL;
const password = process.env.DEMO_PASSWORD || randomBytes(32).toString('base64url');
assert.ok(image && database, 'Built image and disposable DATABASE_URL are required');
if (process.env.NEANDER_TEMPLATE_IMAGES) assert.equal(JSON.parse(process.env.NEANDER_TEMPLATE_IMAGES).web, image);
const name = `roster-template-${randomUUID()}`, port = await freePort(), origin = `http://127.0.0.1:${port}`;
const containerDatabase = new URL(database);
if (process.platform !== 'linux' && ['127.0.0.1', 'localhost'].includes(containerDatabase.hostname)) containerDatabase.hostname = 'host.docker.internal';
const network = process.platform === 'linux' ? ['--network', 'host', '--env', `PORT=${port}`] : ['--publish', `127.0.0.1:${port}:8080`];
let browser;
const db = new Client({ connectionString: database });
try {
  await db.connect();
  if ((await db.query('SELECT 1 FROM "user" LIMIT 1')).rowCount === 0) {
    const seed = spawnSync('pnpm', ['template:seed'], { stdio: 'inherit', env: { ...process.env, DEMO_PASSWORD: password } });
    assert.equal(seed.status, 0, 'The verifier seeds an explicit fictional fixture only on an empty test database');
  }
  assert.equal((await db.query('SELECT count(*)::int AS n FROM staff')).rows[0].n, 100);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM leave_requests')).rows[0].n, 3);
  execFileSync('docker', ['run', '--detach', '--name', name, ...network,
    '--env', `DATABASE_URL=${containerDatabase}`, '--env', `APP_URL=${origin}`,
    '--env', 'MIGRATION_DATABASE_URL=invalid-migration-only-url',
    '--env', 'BETTER_AUTH_SECRET=template-smoke-isolated-secret-123456789',
    '--env', 'EMAIL_TRANSPORT=fake', image], { stdio: 'pipe' });
  await waitReady(origin);
  assert.equal((await fetch(`${origin}/api/db`)).status, 200);
  assert.equal((await fetch(`${origin}/api/jobs/outbox`, { method: 'POST' })).status, 401);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${origin}/sign-in`);
  await page.getByLabel('Email', { exact: true }).fill('hana@roster.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(origin + '/');
  await page.getByRole('heading', { name: /Hello, Hana/ }).first().waitFor();
  if (process.env.ROSTER_CAPTURE_TEMPLATE === '1') {
    mkdirSync('template/screenshots', { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: 'template/thumbnail.png' });
  }
  for (const [route, imageName] of [['/directory', 'directory'], ['/calendar', 'calendar']]) {
    await page.goto(origin + route); await page.getByRole('heading', { name: new RegExp(imageName, 'i') }).first().waitFor();
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    const fit = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      overflowing: [...document.querySelectorAll('*')].filter(node => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map(node => ({ tag: node.tagName, classes: node.className, right: node.getBoundingClientRect().right })) }));
    if (fit.scrollWidth > fit.width) {
      mkdirSync('test-results/template', { recursive: true });
      await page.screenshot({ path: `test-results/template/${imageName}-overflow.png`, fullPage: true });
    }
    assert.ok(fit.scrollWidth <= fit.width, JSON.stringify({ route, ...fit }));
    if (process.env.ROSTER_CAPTURE_TEMPLATE === '1') {
      if (imageName === 'calendar') {
        await page.goto(`${origin}/calendar?month=${new Date().getUTCFullYear()}-02`);
        await page.getByRole('heading', { name: 'Calendar', exact: true }).waitFor();
        await page.waitForLoadState('networkidle'); await page.evaluate(() => document.fonts.ready);
      }
      await page.screenshot({ path: `template/screenshots/${imageName}.png` });
    }
  }
  await page.goto(`${origin}/calendar`); await page.getByRole('heading', { name: 'Calendar', exact: true }).waitFor();
  for (const viewport of [{ width: 375, height: 812 }, { width: 375, height: 600 }]) {
    await page.setViewportSize(viewport);
    await page.waitForLoadState('networkidle');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const targets = await page.locator('nav[aria-label="Month"] a, select[name="dept"], form[action="/calendar"] button').evaluateAll(nodes =>
      nodes.map(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })));
    assert.ok(targets.length >= 5);
    assert.ok(targets.every(target => target.width >= 44 && target.height >= 44), JSON.stringify(targets));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/admin/settings`);
  const changed = `Northstar ${randomUUID().slice(0, 8)}`;
  await page.getByLabel('Company name', { exact: true }).fill(changed);
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await page.getByText('Settings saved', { exact: true }).waitFor();
  const seed = spawnSync('pnpm', ['template:seed'], { stdio: 'inherit', env: { ...process.env, DEMO_PASSWORD: password } });
  assert.equal(seed.status, 0);
  execFileSync('docker', ['restart', name], { stdio: 'pipe' });
  await waitReady(origin); await page.reload();
  await assert.doesNotReject(page.getByLabel('Company name', { exact: true }).waitFor());
  assert.equal(await page.getByLabel('Company name', { exact: true }).inputValue(), changed);
  assert.equal((await db.query('SELECT company_name FROM company_settings')).rows[0].company_name, changed);
  assert.deepEqual(errors, []);
  console.log('PASS: exact image, 100 fictional staff, populated directory/calendar, HR settings edit survives seed retry and restart; unauthenticated tick denied.');
} catch (error) {
  spawnSync('docker', ['logs', '--tail', '35', name], { stdio: 'inherit' });
  throw error;
} finally {
  await browser?.close(); await db.end();
  const result = spawnSync('docker', ['rm', '--force', name], { stdio: 'pipe' });
  if (result.status !== 0) throw new Error(`Container cleanup failed: ${name}`);
}

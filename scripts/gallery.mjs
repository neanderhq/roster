import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { startPostgres } from './test-postgres.mjs';
import { freePort, waitReady } from './test-server.mjs';

const fixedNow = '2027-02-01T09:00:00Z';
const viewport = { width: 1440, height: 900 };
const output = '.neander/screenshots';
const controller = new AbortController();
const { signal } = controller;
const interrupt = () => controller.abort();
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);

// Do not inherit application bindings, auth settings or a developer's database URL.
const toolEnv = {
  // Use the same pnpm store as the locked install on hosted runners.
  PNPM_HOME: process.env.PNPM_HOME,
  CI: process.env.CI,
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  SystemRoot: process.env.SystemRoot,
  TMPDIR: process.env.TMPDIR,
  TZ: 'UTC',
  NEXT_TELEMETRY_DISABLED: '1',
};

async function run(args, env) {
  const command = spawn('pnpm', args, { env, signal, stdio: 'inherit' });
  const [code] = await once(command, 'close');
  assert.equal(code, 0, `pnpm ${args.join(' ')} failed`);
}

async function capture(browser, origin) {
  const page = await browser.newPage({
    viewport, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC',
    colorScheme: 'light', reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date(fixedNow));
  await page.addInitScript(() => {
    // Only browser presentation randomness is fixed. Server authentication is ordinary.
    let state = 20270201;
    Math.random = () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(origin + '/sign-in');
  await page.getByLabel('Email', { exact: true }).fill('hana@roster.test');
  await page.getByLabel('Password', { exact: true }).fill('Roster-Test-Password-1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(origin + '/');

  const images = new Map();
  async function screenshot(name, title) {
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await expect(page.locator('input[type="password"]:visible')).toHaveCount(0);
    const text = await page.locator('body').innerText();
    assert.ok((text.match(/[\w.+-]+@[\w.-]+\.[a-z]+/gi) ?? []).every((email) => email.endsWith('@roster.test')),
      `${name} contains a non-fixture email address`);
    assert.ok(!text.includes('Roster-Test-Password-1'), `${name} contains fixture sign-in material`);
    const bundledFontLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      const primaryFont = getComputedStyle(document.body).fontFamily.split(',')[0].trim().replace(/["']/g, '');
      return [...document.fonts].some((font) =>
        font.family.replace(/["']/g, '') === primaryFont && font.status === 'loaded');
    });
    assert.ok(bundledFontLoaded, `${name} did not load the bundled font`);
    // The highlight behind the current entry is placed by script, a moment after the page shows.
    await page.waitForFunction(() => [...document.querySelectorAll('[data-slide-track]')].every((track) => 'slideReady' in track.dataset)
      && document.getAnimations().every((animation) => animation.playState === 'finished'));
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' });
    assert.equal(png.readUInt32BE(16), viewport.width, `${name} has the wrong width`);
    assert.equal(png.readUInt32BE(20), viewport.height, `${name} has the wrong height`);
    assert.ok(![...images.values()].some((image) => image.equals(png)), `${name} duplicates another screenshot`);
    images.set(name, png);
  }

  const balance = page.getByRole('region', { name: 'Your leave' });
  await expect(balance.getByRole('button', { name: /days? left in 2027/ })).toBeVisible();
  await screenshot('cover.png', 'Hello, Hana');

  const directory = await page.goto(origin + '/directory');
  assert.equal(directory?.status(), 200);
  await expect(page.getByRole('row', { name: /Ana Silva.*ana@roster\.test/ })).toBeInViewport();
  await screenshot('directory.png', 'Directory');

  const calendar = await page.goto(origin + '/calendar?range=1w&from=2027-03-01');
  assert.equal(calendar?.status(), 200);
  const grid = page.getByRole('region', { name: 'Leave from 1 – 7 Mar 2027' });
  await expect(grid.getByRole('link', { name: /Ana Silva: on leave Mon 1 – Fri 5 Mar/ })).toBeInViewport();
  await screenshot('calendar.png', 'Calendar');

  assert.deepEqual(errors, [], 'Unexpected browser errors during gallery capture');
  signal.throwIfAborted();
  await mkdir(output, { recursive: true });
  for (const [name, png] of images) await writeFile(`${output}/${name}`, png);
  console.log(`Captured ${[...images.keys()].join(', ')} at ${viewport.width} × ${viewport.height}`);
}

let postgres, app, appClosed, browser;
try {
  postgres = await startPostgres(signal);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const fixtureEnv = {
    ...toolEnv,
    APP_URL: origin,
    HOSTNAME: '127.0.0.1',
    PORT: String(port),
    DATABASE_URL: postgres.hostUrl,
    MIGRATION_DATABASE_URL: postgres.hostUrl,
    BETTER_AUTH_SECRET: 'gallery-fixture-only-local-session-secret',
    EMAIL_TRANSPORT: 'fake',
    ROSTER_ALLOW_FIXED_CLOCK: '1',
    ROSTER_FIXED_NOW: fixedNow,
  };
  await run(['exec', 'tsx', 'scripts/migrate.ts'], { ...fixtureEnv, NODE_ENV: 'development' });
  await run(['exec', 'tsx', '--import', './scripts/register-server-only.mjs', 'scripts/seed-synthetic.ts',
    '--profile', 'acceptance'], { ...fixtureEnv, NODE_ENV: 'development' });
  await run(['build'], { ...fixtureEnv, NODE_ENV: 'production' });

  app = spawn(process.execPath, ['.next/standalone/server.js'], {
    env: { ...fixtureEnv, MIGRATION_DATABASE_URL: 'invalid-migration-only-url', NODE_ENV: 'production' },
    stdio: 'inherit', signal,
  });
  // An aborted start emits an error before the child closes.
  app.on('error', (error) => {
    if (!signal.aborted) console.error(error.message);
  });
  appClosed = new Promise((resolve) => app.once('close', resolve));
  await waitReady(origin, () => !app.pid || app.exitCode !== null || app.signalCode !== null || signal.aborted);
  // Redrawn only in part, a rounded corner can differ by one shade from one run to the next.
  browser = await chromium.launch({ args: ['--disable-partial-raster'] });
  signal.addEventListener('abort', () => void browser.close(), { once: true });
  signal.throwIfAborted();
  await capture(browser, origin);
} finally {
  try {
    await browser?.close();
  } finally {
    try {
      if (app) {
        app.kill();
        await appClosed;
      }
    } finally {
      postgres?.stop();
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', interrupt);
    }
  }
}

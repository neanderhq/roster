import assert from 'node:assert/strict';
import { execFileSync,spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';
import { freePort,waitReady } from './test-server.mjs';
const image=process.env.NEANDER_TEMPLATE_IMAGE||'neander-app-starter:ci';
const name='starter-check-'+randomUUID(),port=await freePort(),origin=`http://127.0.0.1:${port}`;
let browser;
try {
  execFileSync('docker',['run','--detach','--name',name,'--publish',`127.0.0.1:${port}:8080`,image],{stdio:'pipe'});
  await waitReady(origin);
  const response=await fetch(origin+'/api/health');assert.deepEqual(await response.json(),{status:'ok'});
  assert.equal((await fetch(origin+'/api/missing',{redirect:'manual'})).status,307);
  const signIn=await fetch(origin+'/sign-in');assert.equal(signIn.status,200);assert.match(signIn.headers.get('content-security-policy')??'',/nonce-/);
  browser=await chromium.launch({headless:true});const page=await browser.newPage();const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin,{waitUntil:'networkidle'});
  // Without a session, / sends the visitor to the sign-in page, which must render with no environment at all.
  assert.equal(new URL(page.url()).pathname,'/sign-in');assert.ok(await page.title());
  await page.getByRole('heading',{name:'Sign in to Roster'}).waitFor();
  const assets=await page.locator('script[src]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('src')));
  assert.ok(assets.some(s=>s.startsWith('/_next/static/')));
  for(const asset of assets){const r=await fetch(new URL(asset,origin));assert.equal(r.status,200);}
  mkdirSync('test-results',{recursive:true});await page.screenshot({path:'test-results/desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'test-results/mobile.png',fullPage:true});assert.deepEqual(errors,[]);
  execFileSync('docker',['restart',name],{stdio:'pipe'});await waitReady(origin);await page.reload();await page.getByRole('heading',{name:'Sign in to Roster'}).waitFor();
  execFileSync('docker',['rm','--force',name],{stdio:'pipe'});
  execFileSync('docker',['run','--detach','--name',name,'--publish',`127.0.0.1:${port}:8080`,
    '--env','MIGRATION_DATABASE_URL=invalid-migration-only-url',
    '--env',`APP_URL=${origin}`,'--env','BETTER_AUTH_SECRET=production-smoke-only-secret-123456789',image],{stdio:'pipe'});
  await waitReady(origin);
  await page.goto(origin,{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:'Sign in to Roster'}).waitFor();
  const database=await fetch(origin+'/api/db');assert.equal(database.status,503);
  assert.deepEqual(await database.json(),{status:'unavailable',database:'unavailable'});
  assert.deepEqual(errors,[]);
  console.log('PASS: malformed migration-only URL does not block web startup; missing application database still returns 503.');
  console.log('PASS: built-container health/404, rendered shell, static JS, restart and mobile-width smoke. Product features are not implemented or certified.');
} finally {
  await browser?.close();const result=spawnSync('docker',['rm','--force',name],{stdio:'pipe'});
  if(result.status!==0)throw new Error('Container cleanup failed: '+name);
}

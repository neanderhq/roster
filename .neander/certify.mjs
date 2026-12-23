import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';

const origin = new URL(process.env.NEANDER_CERTIFICATION_ORIGIN);
const inbox = process.env.NEANDER_CERTIFICATION_INBOX;
const mailToken = process.env.NEANDER_CERTIFICATION_MAIL_TOKEN;
assert.equal(origin.href, `${origin.origin}/`);
assert.equal(origin.protocol, 'https:');
assert.ok(inbox && mailToken, 'Require the disposable staging inbox');

let cookie;
async function app(path, { status = 200, method = 'GET', body, headers = {}, anonymous = false } = {}) {
  const response = await fetch(new URL(path, origin), {
    method, redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: {
      Origin: origin.origin,
      ...(!anonymous && cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, status, `${method} ${path}`);
  return response;
}

function session(response) {
  const value = response.headers.getSetCookie().map(part => part.split(';', 1)[0]).join('; ');
  assert.ok(value, 'Sign-in establishes a session');
  return value;
}

async function mailbox(path) {
  const response = await fetch(new URL(path, 'https://api.mail.tm'), {
    headers: { Authorization: `Bearer ${mailToken}` }, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, 'Read the disposable mailbox');
  return response.json();
}

async function waitForMail(subject, link, timeout = 180_000) {
  const inspected = new Set();
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const listed of (await mailbox('/messages'))['hydra:member']) {
      if (inspected.has(listed.id) || !subject.test(listed.subject)) continue;
      const message = await mailbox(`/messages/${encodeURIComponent(listed.id)}`);
      const content = [message.text, ...(message.html || [])].join('\n');
      if (message.to.some(item => item.address === inbox) && content.includes(origin.origin + link)) return message.id;
      inspected.add(listed.id);
    }
    await pause(3_000);
  }
  throw new Error('No matching email arrived from this deployment');
}

const ready = await app('/ready');
assert.equal(await ready.text(), '');
assert.equal(ready.headers.has('set-cookie'), false);

const password = `Roster-${randomUUID()}`;
const database = await (await app('/api/db')).json();
assert.equal(database.database, 'connected');
const seen = new Set((await mailbox('/messages'))['hydra:member'].map(message => message.id));
await app('/api/publisher-setup', { method: 'POST', body: { action: 'send-link', email: inbox } });
const deadline = Date.now() + 150_000;
let code;
while (!code && Date.now() < deadline) {
  for (const listed of (await mailbox('/messages'))['hydra:member']) {
    if (seen.has(listed.id)) continue;
    const message = await mailbox(`/messages/${encodeURIComponent(listed.id)}`);
    seen.add(listed.id);
    if (!message.to.some(item => item.address === inbox)) continue;
    for (const raw of message.text?.match(/https:\/\/[^\s<>]+/g) || []) {
      const url = URL.parse(raw);
      const link = url && URL.parse(url.searchParams.get('link') ?? raw);
      const next = link && URL.parse(link.searchParams.get('continueUrl') ?? '');
      if (next?.origin !== origin.origin || next.pathname !== '/setup') continue;
      code = link.searchParams.get('oobCode');
      if (code) break;
    }
    if (code) break;
  }
  if (!code) await pause(3_000);
}
assert.ok(code, 'The verified publisher receives the staging sign-in link');
await app('/api/publisher-setup', { status: 201, method: 'POST', body: {
  name: 'Fictional Roster HR administrator', email: inbox, password, code,
} });
cookie = session(await app('/api/auth/sign-in/email', {
  method: 'POST', body: { email: inbox, password },
}));
const identity = await (await app('/api/auth/get-session')).json();
assert.ok(identity?.user?.id);
assert.equal(identity.user.role, 'hr_admin');

let deliveryId;
let messageId;
try {
  const delivery = await (await app('/api/admin/email/test', {
    status: 202, method: 'POST', body: { to: inbox },
  })).json();
  deliveryId = delivery.id;
  assert.ok(deliveryId && /^[a-f0-9-]{36}$/.test(delivery.reference));
  messageId = await waitForMail(/^Neander Employee Directory & Leave test email$/, `/admin/email?delivery=${delivery.reference}`, 420_000);
} finally {
  await app('/api/auth/sign-out', { method: 'POST', body: {} });
}

await writeFile(process.argv[2], JSON.stringify({
  auth: { status: 'passed', reference: `member:${identity.user.id}` },
  database: { status: 'passed', reference: `outbox-row:${deliveryId}` },
  email: { status: 'passed', reference: `message:${messageId}` },
  scheduling: { status: 'passed', reference: `scheduled-email:${deliveryId}` },
  functions: { status: 'passed', reference: `roster-outbox-delivery:${messageId}` },
}));

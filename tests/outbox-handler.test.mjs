import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { handler } from '../functions/outbox/outbox.mjs';
test('handler refuses event destinations and requires private job auth', async () => {
  process.env.ROSTER_APP_URL = 'http://localhost:3000';
  await assert.rejects(handler({ jobsSecret: 'x'.repeat(32), url: 'https://untrusted.test' }), /HTTPS/);
  process.env.ROSTER_APP_URL = 'https://roster.example.test';
  await assert.rejects(handler({ url: 'https://untrusted.test' }), /authentication/);
  delete process.env.ROSTER_APP_URL;
});

test('handler authenticates only to its bound HTTPS origin and surfaces callback failure', async () => {
  process.env.ROSTER_APP_URL = 'https://roster.example.test';
  const send = mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 200 }));
  try {
    assert.deepEqual(await handler({ jobsSecret: 'x'.repeat(32), url: 'https://untrusted.test' }), { status: 'ok' });
    const [url, options] = send.mock.calls[0].arguments;
    assert.equal(url.toString(), 'https://roster.example.test/api/jobs/outbox');
    assert.equal(options.headers.authorization, 'Bearer ' + 'x'.repeat(32));
    assert.equal(options.redirect, 'error');
    send.mock.mockImplementation(async () => new Response('{}', { status: 401 }));
    await assert.rejects(handler({ jobsSecret: 'x'.repeat(32) }), /401/);
  } finally { send.mock.restore(); delete process.env.ROSTER_APP_URL; }
});

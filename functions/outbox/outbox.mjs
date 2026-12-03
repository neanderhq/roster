/** Scheduled private invocation; destination is bound by Neander, never supplied by an event. */
export async function handler(event) {
  const origin = new URL(process.env.ROSTER_APP_URL);
  if (origin.protocol !== 'https:' || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error('A published HTTPS ROSTER_APP_URL is required');
  }
  if (typeof event?.jobsSecret !== 'string' || event.jobsSecret.length < 32) throw new Error('Missing job authentication');
  const response = await fetch(new URL('/api/jobs/outbox', origin), {
    method: 'POST', headers: { authorization: `Bearer ${event.jobsSecret}` },
    signal: AbortSignal.timeout(25_000), redirect: 'error',
  });
  if (!response.ok) throw new Error(`Outbox callback failed (${response.status})`);
  return { status: 'ok' };
}

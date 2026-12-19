import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { freePort } from './test-server.mjs';

/** Starts a disposable PostgreSQL fixture on loopback for browser tests. */
export async function startPostgres(signal) {
  const name = 'roster-test-pg-' + randomUUID();
  const port = await freePort();
  const stop = () => execFileSync('docker', ['rm', '--force', name], { stdio: 'pipe' });
  signal?.throwIfAborted();
  execFileSync('docker', ['run', '--detach', '--rm', '--name', name, '--env', 'POSTGRES_USER=roster_owner',
    '--env', 'POSTGRES_PASSWORD=e2e-only', '--env', 'POSTGRES_DB=roster', '--publish', `127.0.0.1:${port}:5432`, 'docker.io/library/postgres:17-alpine'], { stdio: 'pipe' });
  try {
    for (let attempt = 0; attempt < 60; attempt++) {
      // Wait on TCP because initial seeding uses a temporary socket-only server.
      const ready = spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'roster_owner', '-d', 'roster'], { stdio: 'pipe' });
      if (ready.status === 0) {
        const host = process.platform === 'linux' ? '127.0.0.1' : 'host.docker.internal';
        return {
          hostUrl: `postgresql://roster_owner:e2e-only@127.0.0.1:${port}/roster`,
          containerUrl: `postgresql://roster_owner:e2e-only@${host}:${port}/roster`,
          stop,
        };
      }
      await setTimeout(500, undefined, { signal });
    }
    throw new Error('Fixture PostgreSQL did not become ready');
  } catch (error) {
    stop();
    throw error;
  }
}

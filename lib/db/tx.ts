import "server-only";
import { db, type Database } from "./client";
import { isSerializationFailure } from "./pg-error";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const MIN_DELAY_MS = 20;
const MAX_DELAY_MS = 120;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn` in one transaction. Deadlocks (40P01) and serialization failures (40001)
 * are retried up to `retries` times after a 20-120 ms jittered pause; every other
 * error is rethrown unchanged.
 */
export async function withTransaction<T>(
  fn: (tx: Tx) => Promise<T>,
  { retries = 3 }: { retries?: number } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await db().transaction(fn);
    } catch (error) {
      if (attempt >= retries || !isSerializationFailure(error)) throw error;
      await sleep(MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS));
    }
  }
}

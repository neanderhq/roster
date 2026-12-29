import "server-only";
import { sql } from "drizzle-orm";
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

export type LockedEntitlement = {
  staffId: string;
  year: number;
  version: number;
  allowance: number;
  opening: number;
  adjustments: number;
  used: number;
  pending: number;
  available: number;
};

/**
 * Serializes every change to one person's balance for one leave year. Creates the
 * entitlement from the company default when there is none (safe under parallel calls),
 * waiting for a default that is being changed right now,
 * locks the row with FOR UPDATE, then reads the figures from `v_balance_summary`. The
 * figures are read after the lock, so they include everything committed by earlier
 * writers. Call it before any write that changes a balance.
 */
export async function lockEntitlement(tx: Tx, staffId: string, year: number): Promise<LockedEntitlement> {
  await tx.execute(sql`
    INSERT INTO leave_entitlements (staff_id, year, annual_allowance, opening_balance)
    SELECT ${staffId}, ${year}::int, part_year_allowance(default_allowance(allowance_history, default_annual_allowance, ${year}::int), ${year}::int, (SELECT start_date FROM staff WHERE user_id = ${staffId})), 0
    FROM company_settings
    WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM leave_entitlements WHERE staff_id = ${staffId} AND year = ${year}::int)
    FOR SHARE
    ON CONFLICT DO NOTHING
  `);
  await tx.execute(sql`SELECT 1 FROM leave_entitlements WHERE staff_id = ${staffId} AND year = ${year} FOR UPDATE`);
  const result = await tx.execute(sql`
    SELECT s.staff_id, s.year, e.version, s.allowance, s.opening, s.adjustments, s.used, s.pending, s.available
    FROM v_balance_summary s
    JOIN leave_entitlements e ON e.staff_id = s.staff_id AND e.year = s.year
    WHERE s.staff_id = ${staffId} AND s.year = ${year}
  `);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new Error("entitlement row missing after lock");
  // Race tests only: hold the lock for a while after reading, so competing writers queue up.
  const pause = process.env.NODE_ENV === "test" ? Number(process.env.TEST_PAUSE_AFTER_BALANCE_READ) : 0;
  if (pause > 0) await sleep(pause);
  return {
    staffId: String(row.staff_id),
    year: Number(row.year),
    version: Number(row.version),
    allowance: Number(row.allowance),
    opening: Number(row.opening),
    adjustments: Number(row.adjustments),
    used: Number(row.used),
    pending: Number(row.pending),
    available: Number(row.available),
  };
}

import { getEnv } from "./env";

/** The only source of "now" for business rules, so tests and E2E can freeze time. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export function fixedClock(iso: string): Clock {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) throw new Error(`Invalid clock instant: ${iso}`);
  return { now: () => new Date(instant.getTime()) };
}

let testClock: Clock | null = null;

/** Installs (or clears, with null) a fixed clock for unit and DB tests. */
export function setTestClock(clock: Clock | null): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("setTestClock() is only allowed when NODE_ENV is 'test'");
  }
  testClock = clock;
}

/**
 * Moves the clock while a seeding script replays history through the services. Refused when
 * NODE_ENV is "production", and the seeder refuses to run there as well.
 */
export function setClockForSeeding(clock: Clock | null): void {
  if (process.env.NODE_ENV === "production") throw new Error("setClockForSeeding() is not allowed when NODE_ENV is 'production'");
  testClock = clock;
}

/**
 * System time, unless a test installed a clock, or a local E2E container opted in with
 * ROSTER_FIXED_NOW and ROSTER_ALLOW_FIXED_CLOCK=1 (lib/env.ts rejects that pair for any
 * non-local APP_URL, so production cannot run with a frozen clock).
 */
export function getClock(): Clock {
  if (testClock) return testClock;
  const { ROSTER_FIXED_NOW, ROSTER_ALLOW_FIXED_CLOCK } = getEnv();
  if (ROSTER_ALLOW_FIXED_CLOCK === "1" && ROSTER_FIXED_NOW) return fixedClock(ROSTER_FIXED_NOW);
  return systemClock;
}

import { afterEach, describe, expect, it } from "vitest";
import { fixedClock, getClock, setTestClock, systemClock } from "../../lib/clock";
import { getEnv, resetEnvCache } from "../../lib/env";

const KEYS = ["APP_URL", "ROSTER_FIXED_NOW", "ROSTER_ALLOW_FIXED_CLOCK"] as const;

afterEach(() => {
  setTestClock(null);
  for (const key of KEYS) delete process.env[key];
  resetEnvCache();
});

describe("clock", () => {
  it("uses the system clock by default", () => {
    expect(getClock()).toBe(systemClock);
  });

  it("returns a fixed instant, and a fresh Date each call", () => {
    const clock = fixedClock("2027-02-01T09:00:00Z");
    expect(clock.now().toISOString()).toBe("2027-02-01T09:00:00.000Z");
    expect(clock.now()).not.toBe(clock.now());
  });

  it("rejects an invalid instant", () => {
    expect(() => fixedClock("not a date")).toThrow(/Invalid clock instant/);
  });

  it("uses an installed test clock", () => {
    setTestClock(fixedClock("2027-02-01T00:00:00Z"));
    expect(getClock().now().getUTCFullYear()).toBe(2027);
  });

  it("refuses setTestClock outside NODE_ENV=test", () => {
    const original = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = "production";
    try {
      expect(() => setTestClock(fixedClock("2027-02-01T00:00:00Z"))).toThrow(/only allowed/);
    } finally {
      (process.env as Record<string, string>).NODE_ENV = original!;
    }
  });

  it("honours ROSTER_FIXED_NOW only with the opt-in and a local APP_URL", () => {
    process.env.ROSTER_FIXED_NOW = "2027-02-01T00:00:00Z";
    resetEnvCache();
    expect(getClock()).toBe(systemClock); // no opt-in

    process.env.ROSTER_ALLOW_FIXED_CLOCK = "1";
    process.env.APP_URL = "http://127.0.0.1:8080";
    resetEnvCache();
    expect(getClock().now().toISOString()).toBe("2027-02-01T00:00:00.000Z");
  });

  it.each([undefined, "https://roster.example.com", "http://localhost.evil.test"])(
    "refuses to start with a frozen clock and APP_URL=%s",
    (appUrl) => {
      process.env.ROSTER_ALLOW_FIXED_CLOCK = "1";
      process.env.ROSTER_FIXED_NOW = "2027-02-01T00:00:00Z";
      if (appUrl) process.env.APP_URL = appUrl;
      resetEnvCache();
      expect(() => getEnv()).toThrow(/ROSTER_ALLOW_FIXED_CLOCK/);
    },
  );
});

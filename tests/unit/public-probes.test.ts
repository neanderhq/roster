import { afterEach, expect, it, vi } from "vitest";
import { GET as getDatabaseReadiness } from "@/app/api/db/route";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getStartupReadiness } from "@/app/ready/route";
import { resetEnvCache } from "@/lib/env";

const { connect, query, end, pool, clients } = vi.hoisted(() => ({
  connect: vi.fn().mockResolvedValue(undefined),
  query: vi.fn().mockResolvedValue(undefined),
  end: vi.fn().mockResolvedValue(undefined),
  pool: vi.fn(),
  clients: [] as import("node:events").EventEmitter[],
}));

vi.mock("pg", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    Client: class extends EventEmitter {
      connect = connect;
      query = query;
      end = end;
      constructor() {
        super();
        clients.push(this);
      }
    },
    Pool: pool,
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

it("keeps concurrent public probes off the application pool", async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/roster");

  const responses = await Promise.all(Array.from({ length: 4 }, async () => ({
    health: getHealth(),
    startup: getStartupReadiness(),
    database: await getDatabaseReadiness(),
  })));

  for (const { health, startup, database } of responses) {
    expect(health.status).toBe(200);
    expect(startup.status).toBe(503);
    expect(database.status).toBe(200);
    expect(await database.json()).toEqual({ status: "ok", database: "connected" });
  }
  expect(getStartupReadiness().status).toBe(200);
  expect(pool).not.toHaveBeenCalled();
  expect(connect).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenCalledTimes(2);
  expect(end).toHaveBeenCalledTimes(2);

  query.mockRejectedValueOnce(new Error("fixture database unavailable"));
  const unavailable = await getDatabaseReadiness();
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toEqual({ status: "unavailable", database: "unavailable" });
  expect(getStartupReadiness().status).toBe(200);
  expect(pool).not.toHaveBeenCalled();
  expect(query).toHaveBeenLastCalledWith("SELECT 1");

  query.mockImplementationOnce(async () => {
    clients.at(-1)!.emit("error", new Error("fixture connection dropped after connect"));
  });
  const interrupted = await getDatabaseReadiness();
  expect(interrupted.status).toBe(503);
  expect(await interrupted.json()).toEqual({ status: "unavailable", database: "unavailable" });
  expect((await getDatabaseReadiness()).status).toBe(200);
  expect(pool).not.toHaveBeenCalled();
});

it("rejects invalid application database configuration before opening a connection", async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/roster");
  vi.stubEnv("MAINTENANCE_MODE", "invalid");
  const opened = connect.mock.calls.length;
  const unavailable = await getDatabaseReadiness();
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toEqual({ status: "unavailable", database: "unavailable" });
  expect(connect).toHaveBeenCalledTimes(opened);
});

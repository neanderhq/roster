import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setTestClock } from "../../lib/clock";
import { applyMigrations } from "../../lib/db/migrate";
import { withTransaction } from "../../lib/db/tx";
import { resetEnvCache } from "../../lib/env";
import { FakeSender } from "../../lib/email/fake-sender";
import { setEmailSender } from "../../lib/email";
import { BACKOFF_MINUTES, cleanupOutbox, drainAfterCommit, drainOutbox, enqueueEmail } from "../../lib/email/outbox";
import { createTestDatabase, dropTestDatabase, type DirectDatabase } from "./helpers";

const T0 = new Date("2026-03-02T09:00:00.000Z");
let current = T0;
const minutes = (n: number) => new Date(current.getTime() + n * 60_000);
const advance = (n: number) => {
  current = minutes(n);
};

let database: DirectDatabase;
const fake = new FakeSender();

type Row = { status: string; attempts: number; payload: unknown; next_attempt_at: Date; provider_message_id: string | null; last_error: string | null };
const rowByKey = async (key: string): Promise<Row> =>
  (await database.client.query<Row>("SELECT * FROM email_outbox WHERE idempotency_key = $1", [key])).rows[0]!;

const enqueue = (key: string, to = "hana@roster.test") =>
  withTransaction((tx) =>
    enqueueEmail(tx, { kind: "test", to, payload: { link: "https://roster.example.com/" }, idempotencyKey: key }),
  );

beforeAll(async () => {
  database = await createTestDatabase("roster_outbox");
  await applyMigrations(database.url);
  process.env.DATABASE_URL = database.url;
  resetEnvCache();
  setEmailSender(fake);
});

beforeEach(async () => {
  current = T0;
  setTestClock({ now: () => current });
  fake.reset();
  await database.client.query("DELETE FROM email_outbox");
});

afterAll(async () => {
  setTestClock(null);
  setEmailSender(null);
  const globals = globalThis as { postgresPool?: { end(): Promise<void> }; rosterDb?: unknown };
  await globals.postgresPool?.end();
  delete globals.postgresPool;
  delete globals.rosterDb;
  delete process.env.DATABASE_URL;
  resetEnvCache();
  await dropTestDatabase(database);
});

describe("enqueueEmail", () => {
  it("leaves no row when the surrounding transaction rolls back", async () => {
    await expect(
      withTransaction(async (tx) => {
        await enqueueEmail(tx, { kind: "test", to: "hana@roster.test", payload: { link: "https://roster.example.com/" }, idempotencyKey: "rolled-back" });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const { rows } = await database.client.query("SELECT 1 FROM email_outbox");
    expect(rows).toHaveLength(0);
  });

  it("returns null for a duplicate idempotency key and keeps one row", async () => {
    expect(await enqueue("dup")).toEqual(expect.any(String));
    expect(await enqueue("dup")).toBeNull();
    const { rows } = await database.client.query("SELECT 1 FROM email_outbox");
    expect(rows).toHaveLength(1);
  });

  it("rejects a payload that does not match the kind's schema", async () => {
    await expect(
      withTransaction((tx) =>
        enqueueEmail(tx, { kind: "test", to: "hana@roster.test", payload: {} as never, idempotencyKey: "bad" }),
      ),
    ).rejects.toThrow();
  });
});

describe("drainOutbox", () => {
  it("sends each row exactly once when two drains run concurrently", async () => {
    const keys = Array.from({ length: 20 }, (_, i) => `concurrent-${i}`);
    for (const key of keys) await enqueue(key);
    fake.delayMs = 15;
    const [a, b] = await Promise.all([drainOutbox({ limit: 20 }), drainOutbox({ limit: 20 })]);
    expect(a.sent + b.sent).toBe(20);
    expect([...fake.attempts].sort()).toEqual([...keys].sort());
    expect([...fake.sentKeys()].sort()).toEqual([...keys].sort());
  });

  it("clears the payload and records the provider id once sent", async () => {
    await enqueue("sent-1");
    const result = await drainOutbox();
    expect(result).toMatchObject({ sent: 1, failed: 0, dead: 0, remaining: 0 });
    const row = await rowByKey("sent-1");
    expect(row.status).toBe("sent");
    expect(row.payload).toBeNull();
    expect(row.provider_message_id).toBe("fake-1");
    expect(row.attempts).toBe(1);
  });

  it("retries with backoff and ends sent with attempts = 3 after two failures", async () => {
    await enqueue("retry");
    fake.failNext(2);

    expect(await drainOutbox()).toMatchObject({ sent: 0, failed: 1 });
    let row = await rowByKey("retry");
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(1);
    expect(row.next_attempt_at.toISOString()).toBe(minutes(BACKOFF_MINUTES[0]).toISOString());

    // Not due yet: nothing is attempted.
    expect(await drainOutbox()).toMatchObject({ sent: 0, failed: 0 });
    expect(fake.attempts).toHaveLength(1);

    advance(BACKOFF_MINUTES[0]);
    expect(await drainOutbox()).toMatchObject({ failed: 1 });
    row = await rowByKey("retry");
    expect(row.attempts).toBe(2);
    expect(row.next_attempt_at.toISOString()).toBe(minutes(BACKOFF_MINUTES[1]).toISOString());

    advance(BACKOFF_MINUTES[1]);
    expect(await drainOutbox()).toMatchObject({ sent: 1 });
    row = await rowByKey("retry");
    expect(row.status).toBe("sent");
    expect(row.attempts).toBe(3);
  });

  it("dead-letters after the sixth failed attempt, following the backoff schedule", async () => {
    await enqueue("six");
    fake.failNext(6);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await drainOutbox();
      const row = await rowByKey("six");
      expect(row.status).toBe("failed");
      expect(row.next_attempt_at.toISOString()).toBe(minutes(BACKOFF_MINUTES[attempt - 1]!).toISOString());
      advance(BACKOFF_MINUTES[attempt - 1]!);
    }
    expect(await drainOutbox()).toMatchObject({ dead: 1 });
    const row = await rowByKey("six");
    expect(row.status).toBe("dead");
    expect(row.attempts).toBe(6);
    advance(10_000);
    expect(await drainOutbox()).toMatchObject({ sent: 0, failed: 0, dead: 0, remaining: 0 });
  });

  it("dead-letters a permanent failure immediately", async () => {
    await enqueue("permanent");
    fake.failNext(1, "permanent");
    expect(await drainOutbox()).toMatchObject({ dead: 1 });
    const row = await rowByKey("permanent");
    expect(row.status).toBe("dead");
    expect(row.attempts).toBe(1);
  });

  it("claims again a row stuck in sending after its lock expired", async () => {
    await enqueue("crashed");
    await database.client.query(
      "UPDATE email_outbox SET status = 'sending', attempts = 1, locked_until = $1 WHERE idempotency_key = 'crashed'",
      [minutes(-1)],
    );
    expect(await drainOutbox()).toMatchObject({ sent: 1 });
    expect((await rowByKey("crashed")).attempts).toBe(2);
  });

  it("leaves a row whose lock is still held alone", async () => {
    await enqueue("held");
    await database.client.query(
      "UPDATE email_outbox SET status = 'sending', attempts = 1, locked_until = $1 WHERE idempotency_key = 'held'",
      [minutes(1)],
    );
    expect(await drainOutbox()).toMatchObject({ sent: 0 });
    expect(fake.attempts).toHaveLength(0);
  });

  it("hands unprocessed rows back when the time budget is spent", async () => {
    await enqueue("budget-1");
    await enqueue("budget-2");
    const result = await drainOutbox({ budgetMs: 0 });
    expect(result).toMatchObject({ sent: 0, remaining: 2 });
    expect(fake.attempts).toHaveLength(0);
    const row = await rowByKey("budget-1");
    expect(row.status).toBe("pending");
    expect(row.attempts).toBe(0);
  });

  it("limits a drain to the requested ids", async () => {
    const wanted = await enqueue("wanted");
    await enqueue("other");
    expect(await drainOutbox({ ids: [wanted!] })).toMatchObject({ sent: 1, remaining: 1 });
    expect(fake.sentKeys()).toEqual(["wanted"]);
  });

  it("dead-letters an unknown kind without calling the sender", async () => {
    await database.client.query(
      "INSERT INTO email_outbox (idempotency_key, kind, to_email, payload, next_attempt_at) VALUES ('unknown', 'nope', 'hana@roster.test', '{}', $1)",
      [T0],
    );
    expect(await drainOutbox()).toMatchObject({ dead: 1 });
    expect(fake.attempts).toHaveLength(0);
  });
});

describe("logging", () => {
  it("writes no URL and no full recipient address, even when the provider error contains both", async () => {
    const lines: string[] = [];
    const capture = (chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    };
    const out = vi.spyOn(process.stdout, "write").mockImplementation(capture);
    const err = vi.spyOn(process.stderr, "write").mockImplementation(capture);
    try {
      await enqueue("log-1", "carol.private@roster.test");
      await enqueue("log-2", "dave.private@roster.test");
      fake.failureMessage = "rejected carol.private@roster.test, see https://resend.com/docs?token=abc";
      fake.failNext(1);
      await drainOutbox();
      advance(10);
      await drainOutbox();
    } finally {
      out.mockRestore();
      err.mockRestore();
    }
    const output = lines.join("");
    expect(output).toContain("email.retry");
    expect(output).not.toMatch(/https?:/);
    expect(output).not.toMatch(/\.private@|carol|dave/);
    const stored = (await rowByKey("log-1")).last_error ?? "";
    expect(stored).not.toMatch(/https?:|@/);
  });
});

describe("drainAfterCommit", () => {
  it("sends the given rows, ignores null ids and never throws", async () => {
    const id = await enqueue("after-commit");
    await drainAfterCommit([null, id]);
    expect(fake.sentKeys()).toEqual(["after-commit"]);
    await expect(drainAfterCommit([null, undefined])).resolves.toBeUndefined();
    await expect(drainAfterCommit(["not-a-uuid"])).resolves.toBeUndefined();
  });
});

describe("cleanupOutbox", () => {
  it("removes old sent and dead rows and day-old throttle events, and keeps the rest", async () => {
    const old = new Date(T0.getTime() - 91 * 86_400_000);
    const insert = (key: string, status: string, createdAt: Date) =>
      database.client.query(
        "INSERT INTO email_outbox (idempotency_key, kind, to_email, status, created_at) VALUES ($1, 'test', 'hana@roster.test', $2, $3)",
        [key, status, createdAt],
      );
    await insert("old-sent", "sent", old);
    await insert("old-dead", "dead", old);
    await insert("old-failed", "failed", old);
    await insert("recent-sent", "sent", T0);
    await database.client.query("DELETE FROM throttle_events");
    await database.client.query("INSERT INTO throttle_events (key, created_at) VALUES ('a', $1), ('b', $2)", [
      new Date(T0.getTime() - 2 * 86_400_000),
      T0,
    ]);
    await database.client.query("DELETE FROM rate_limit");
    await database.client.query("INSERT INTO rate_limit (id, key, count, last_request) VALUES ('1', 'old', 1, $1), ('2', 'new', 1, $2)", [
      T0.getTime() - 2 * 86_400_000,
      T0.getTime(),
    ]);
    expect(await cleanupOutbox()).toEqual({ outbox: 2, throttle: 1 });
    const limits = (await database.client.query<{ key: string }>("SELECT key FROM rate_limit")).rows;
    expect(limits.map((row) => row.key)).toEqual(["new"]);
    const keys = (await database.client.query<{ idempotency_key: string }>("SELECT idempotency_key FROM email_outbox ORDER BY 1")).rows;
    expect(keys.map((r) => r.idempotency_key)).toEqual(["old-failed", "recent-sent"]);
  });
});

describe("POST /api/jobs/outbox", () => {
  const secret = "s".repeat(40);
  const call = async (authorization?: string) => {
    const { POST } = await import("../../app/api/jobs/outbox/route");
    return POST(new Request("http://localhost/api/jobs/outbox", { method: "POST", headers: authorization ? { authorization } : {} }));
  };

  beforeEach(() => {
    process.env.JOBS_SECRET = secret;
    resetEnvCache();
  });

  afterAll(() => {
    delete process.env.JOBS_SECRET;
    resetEnvCache();
  });

  it("returns 401 without a token or with a wrong one", async () => {
    await enqueue("guarded");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call(`Bearer ${"x".repeat(40)}`)).status).toBe(401);
    expect((await call(secret)).status).toBe(401);
    expect(fake.attempts).toHaveLength(0);
  });

  it("returns 401 when JOBS_SECRET is not configured", async () => {
    delete process.env.JOBS_SECRET;
    resetEnvCache();
    expect((await call("Bearer anything")).status).toBe(401);
  });

  it("drains with the right token and returns counts only", async () => {
    await enqueue("job-1");
    await enqueue("job-2");
    const response = await call(`Bearer ${secret}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ sent: 2, failed: 0, dead: 0, remaining: 0, reminders: 0, cleaned: { outbox: 0, throttle: 0 }, importsCleaned: { batches: 0 } });
  });
});

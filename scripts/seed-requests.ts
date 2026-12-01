import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Client } from "pg";
import type { Company, Person, SeedRequest, SeedStep } from "../tests/fixtures/company";

type Viewer = { userId: string; role: "employee" | "manager" | "hr_admin"; email: string; name: string };

/** A stable UUID for a request, so the same slot always maps to the same idempotency key. */
const keyFor = (slot: string): string => {
  const hex = createHash("md5").update(`seed-request:${slot}`).digest("hex");
  // Version 4 and variant bits set, so the value passes strict UUID validation.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

export type RequestSeedResult = { requests: number; steps: number; skipped: boolean };

/**
 * Replays the company's leave history through the real services (`submitLeave`,
 * `approveLeave`, ...), with the app clock moved to each step. Constraints, events, audit
 * rows and outbox rows are therefore the ones the app would have written. Emails go to a
 * fake transport and are marked sent afterwards, so nothing is ever delivered.
 *
 * The services use the process-wide connection (`DATABASE_URL`), which must point at the
 * same database as `client`. Loading runs once: a database that already has requests is
 * left as it is, so seeding twice gives the same counts.
 */
export async function seedRequestHistory(client: Client, company: Company, userIdOf: (key: string) => string): Promise<RequestSeedResult> {
  const { db } = await import("../lib/db/client");
  const { setClockForSeeding } = await import("../lib/clock");
  const { resetEnvCache } = await import("../lib/env");
  const { submitLeave, editLeave, recordLeaveForEmployee } = await import("../features/leave/service");
  const { approveLeave, rejectLeave, withdrawLeave, cancelLeave } = await import("../features/approvals/service");

  const [{ a }] = (await client.query("SELECT current_database() AS a")).rows as [{ a: string }];
  const [{ b }] = (await db().execute(sql`SELECT current_database() AS b`)).rows as [{ b: string }];
  if (a !== b) throw new Error(`The services connect to "${b}" but the seed targets "${a}". Point DATABASE_URL at the seeded database.`);

  const existing = (await client.query("SELECT count(*)::int AS n FROM leave_requests")).rows[0] as { n: number };
  if (existing.n > 0) return { requests: 0, steps: 0, skipped: true };

  const people = new Map(company.people.map((person) => [person.key, person]));
  const viewerOf = (key: string): Viewer => {
    const person: Person | undefined = people.get(key);
    if (!person) throw new Error(`Unknown person in the request history: ${key}`);
    return { userId: userIdOf(key), role: person.role, email: person.email, name: person.name };
  };

  const previousTransport = process.env.EMAIL_TRANSPORT;
  const previousAppUrl = process.env.APP_URL;
  process.env.EMAIL_TRANSPORT = "fake";
  // Email links need an origin. Seeded mail is never delivered, so a local one is enough.
  process.env.APP_URL ??= "http://localhost:3000";
  resetEnvCache();
  const startedAt = new Date().toISOString();
  let steps = 0;

  try {
    for (const request of company.requests) {
      let id = "";
      let version = 0;
      for (const step of request.steps) {
        setClockForSeeding({ now: () => new Date(step.at) });
        try {
          const result = await run(step, request);
          if (result) {
            id = result.id;
            version = result.version;
          }
          steps += 1;
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new Error(`Seeding ${request.slot} failed at ${step.action} (${step.at}): ${detail}`, { cause: error });
        }
      }

      async function run(step: SeedStep, owner: SeedRequest) {
        const actor = viewerOf(step.by);
        switch (step.action) {
          case "submit":
            return submitLeave(actor, { startDate: step.start, endDate: step.end, note: step.note, idempotencyKey: keyFor(owner.slot) });
          case "record":
            return recordLeaveForEmployee(actor, { employeeId: userIdOf(owner.personKey), startDate: step.start, endDate: step.end, note: step.note });
          case "edit":
            return editLeave(actor, { requestId: id, version, startDate: step.start, endDate: step.end, note: step.note });
          case "approve":
            return approveLeave(actor, { requestId: id, version });
          case "reject":
            return rejectLeave(actor, { requestId: id, version, note: step.note ?? "Not possible" });
          case "withdraw":
            return withdrawLeave(actor, { requestId: id, version });
          case "cancel":
            return cancelLeave(actor, { requestId: id, version, reason: step.note ?? null });
        }
      }
    }
  } finally {
    setClockForSeeding(null);
    if (previousTransport === undefined) delete process.env.EMAIL_TRANSPORT;
    else process.env.EMAIL_TRANSPORT = previousTransport;
    if (previousAppUrl === undefined) delete process.env.APP_URL;
    resetEnvCache();
  }

  // Anything the fake transport has not marked sent yet is history, not mail to deliver.
  await client.query(
    "UPDATE email_outbox SET status = 'sent', sent_at = now(), payload = NULL, locked_until = NULL WHERE status <> 'sent' AND created_at >= $1",
    [startedAt],
  );
  return { requests: company.requests.length, steps, skipped: false };
}

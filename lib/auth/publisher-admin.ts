import "server-only";
import { sql } from "drizzle-orm";
import { activateStaffPassword, inviteInputSchema, passwordSchema } from "@/features/staff/service";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import { db } from "@/lib/db/client";
import { staff, templateInitialization, throttleEvents, user } from "@/lib/db/schema";
import { withTransaction, type Tx } from "@/lib/db/tx";
import { PublisherSetupError, sendPublisherLink, verifyPublisher } from "./publisher";
import { getAuth } from "./server";

export async function publisherSetupAvailable(database: Pick<Tx, "execute"> = db()) {
  const result = await database.execute(sql`
    SELECT 1 FROM template_initialization WHERE id = 'roster-publisher'
    UNION ALL
    SELECT 1 FROM "user"
    WHERE role = 'hr_admin' AND NOT (
      ((id = 'seed-hana' AND email = 'hana@roster.test')
       OR (id = 'seed-hugo' AND email = 'hugo@roster.test'))
      AND EXISTS (SELECT 1 FROM template_initialization WHERE id = 'roster')
    )
    LIMIT 1
  `);
  return !result.rows.length;
}

async function reserveSetupAttempt(ip: string, action: string) {
  const key = `publisher:${action}:${ip}`;
  const now = getClock().now();
  const since = new Date(now.getTime() - 15 * 60_000).toISOString();
  const allowed = await withTransaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
    const count = await tx.execute<{ count: string }>(
      sql`SELECT count(*) AS count FROM throttle_events WHERE key = ${key} AND created_at > ${since}::timestamptz`,
    );
    const allowed = Number(count.rows[0]?.count ?? 0) < 8;
    if (allowed) await tx.insert(throttleEvents).values({ key, createdAt: now.toISOString() });
    return allowed;
  });
  if (!allowed) throw new PublisherSetupError("Too many attempts. Try again later.", 429);
}

function alreadySetUp() {
  return new PublisherSetupError("This workspace already has an HR administrator. Sign in to continue.", 409);
}

export async function requestPublisherSetup(email: string, origin: string, ip: string) {
  const address = inviteInputSchema.shape.email.safeParse(email);
  if (!address.success) throw new PublisherSetupError("Enter a valid email address.", 400);
  await reserveSetupAttempt(ip, "link");
  if (!await publisherSetupAvailable()) throw alreadySetUp();
  await sendPublisherLink(address.data, origin);
}

export async function claimPublisherAdmin(input: Record<string, unknown>, ip: string) {
  const details = inviteInputSchema.safeParse({ name: input.name, email: input.email, role: "hr_admin" });
  if (!details.success) throw new PublisherSetupError("Enter your name and the email you published with.", 400);
  const { name, email } = details.data;
  const password = passwordSchema.safeParse(input.password);
  if (!password.success) throw new PublisherSetupError(password.error.issues[0]!.message, 400);
  const { code } = input;
  if (typeof code !== "string" || !code || code.length > 2048) {
    throw new PublisherSetupError("Open the sign-in link sent to your email.", 401);
  }
  await reserveSetupAttempt(ip, "claim");
  if (!await publisherSetupAvailable()) throw alreadySetUp();
  const context = await getAuth().$context;
  const passwordHash = await context.password.hash(password.data);
  await verifyPublisher(email, code);
  await withTransaction(async (tx) => {
    // Coordinate with the explicit sample initializer and any other setup request.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(727002)`);
    if (!await publisherSetupAvailable(tx)) throw alreadySetUp();
    const staffId = crypto.randomUUID();
    const now = getClock().now();
    await tx.insert(user).values({
      id: staffId, name, email, emailVerified: false, role: "hr_admin", createdAt: now, updatedAt: now,
    });
    await tx.insert(staff).values({ userId: staffId });
    await activateStaffPassword(tx, staffId, passwordHash, now);
    await tx.insert(templateInitialization).values({ id: "roster-publisher" });
    await writeAudit(tx, {
      actorId: staffId, action: "staff.activated", entityType: "staff", entityId: staffId,
      after: { role: "hr_admin", status: "active" },
    });
  }, { retries: 0 });
}

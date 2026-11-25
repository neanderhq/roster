import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getAuth } from "@/lib/auth/server";
import { ROLES } from "@/lib/auth/permissions";
import { hashToken, newToken } from "@/lib/auth/tokens";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import { withTransaction, type Tx } from "@/lib/db/tx";
import { account, invitations, staff, throttleEvents, user } from "@/lib/db/schema";
import { appLink } from "@/lib/email/links";
import { drainAfterCommit, enqueueEmail } from "@/lib/email/outbox";
import { DomainError, mapPgError } from "@/lib/errors";
import type { Viewer } from "@/lib/authz/viewer";

export const INVITE_TTL_DAYS = 7;
export const THROTTLE_WINDOW_MINUTES = 15;
export const THROTTLE_MAX_ATTEMPTS = 10;

export const inviteInputSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address")),
  role: z.enum(ROLES),
  departmentId: z.uuid().optional(),
  managerId: z.string().min(1).optional(),
});
export type InviteInput = z.input<typeof inviteInputSchema>;

export type CreatedInvite = { staffId: string; invitationId: string; token: string; emailId: string | null };

const addDays = (from: Date, days: number) => new Date(from.getTime() + days * 86_400_000);

function requireHr(actor: Viewer | null): void {
  if (actor && actor.role !== "hr_admin") throw new DomainError("FORBIDDEN", "You cannot do that");
}

function validationError(error: z.ZodError): DomainError {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
  return new DomainError("INVALID", "Check the highlighted fields", fieldErrors);
}

async function insertInvitation(tx: Tx, staffId: string, invitedBy: string | null) {
  const token = newToken();
  const now = getClock().now();
  const [row] = await tx
    .insert(invitations)
    .values({
      staffId,
      tokenHash: hashToken(token),
      invitedBy,
      expiresAt: addDays(now, INVITE_TTL_DAYS),
      createdAt: now,
    })
    .returning({ id: invitations.id });
  return { token, invitationId: row!.id };
}

async function enqueueInvitationEmail(
  tx: Tx,
  { to, inviter, token, invitationId }: { to: string; inviter: string; token: string; invitationId: string },
) {
  return enqueueEmail(tx, {
    kind: "invitation",
    to,
    payload: { inviter, link: appLink(`/invite/${token}`) },
    idempotencyKey: `invite:${invitationId}`,
  });
}

/**
 * Creates user + staff (`invited`) + invitation, and, unless `sendEmail` is false, the
 * outbox row, all inside the caller's transaction. There is deliberately no `account` row:
 * nobody can sign in until the invitation is accepted.
 */
export async function createInvite(
  tx: Tx,
  actor: Viewer | null,
  rawInput: InviteInput,
  { sendEmail = true }: { sendEmail?: boolean } = {},
): Promise<CreatedInvite> {
  requireHr(actor);
  const parsed = inviteInputSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;

  if (input.managerId) {
    const [manager] = await tx
      .select({ role: user.role, status: staff.status })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .where(eq(staff.userId, input.managerId))
      .limit(1);
    if (!manager || manager.status === "deactivated" || !(manager.role === "manager" || manager.role === "hr_admin")) {
      throw new DomainError("INVALID", "Choose a manager", { managerId: ["Choose a manager"] });
    }
  }

  const userId = crypto.randomUUID();
  const now = getClock().now();
  await tx.insert(user).values({
    id: userId,
    name: input.name,
    email: input.email,
    emailVerified: false,
    role: input.role,
    createdAt: now,
    updatedAt: now,
  });
  await tx.insert(staff).values({
    userId,
    status: "invited",
    invitedAt: now,
    departmentId: input.departmentId ?? null,
    managerId: input.managerId ?? null,
  });
  const { token, invitationId } = await insertInvitation(tx, userId, actor?.userId ?? null);
  const emailId = sendEmail
    ? await enqueueInvitationEmail(tx, { to: input.email, inviter: actor?.name ?? "Roster", token, invitationId })
    : null;
  await writeAudit(tx, {
    actorId: actor?.userId ?? null,
    action: "staff.invited",
    entityType: "staff",
    entityId: userId,
    after: { role: input.role, status: "invited", departmentId: input.departmentId ?? null, managerId: input.managerId ?? null },
  });
  return { staffId: userId, invitationId, token, emailId };
}

export async function inviteStaff(actor: Viewer, input: InviteInput): Promise<CreatedInvite> {
  const created = await withTransaction((tx) => createInvite(tx, actor, input)).catch((error: unknown) => {
    throw mapPgError(error) ?? error;
  });
  await drainAfterCommit([created.emailId]);
  return created;
}

async function openInvitation(tx: Tx, staffId: string) {
  const [row] = await tx
    .select({ id: invitations.id })
    .from(invitations)
    .where(and(eq(invitations.staffId, staffId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)))
    .limit(1)
    .for("update");
  return row;
}

/** Revokes the open invitation and sends a fresh one. */
export async function resendInvite(actor: Viewer, staffId: string): Promise<CreatedInvite> {
  const created = await withTransaction(async (tx) => {
    requireHr(actor);
    const [person] = await tx
      .select({ name: user.name, email: user.email, status: staff.status })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .where(eq(staff.userId, staffId))
      .limit(1);
    if (!person || person.status !== "invited") throw new DomainError("NOT_FOUND", "No pending invitation");
    const open = await openInvitation(tx, staffId);
    if (open) await tx.update(invitations).set({ revokedAt: getClock().now() }).where(eq(invitations.id, open.id));
    const { token, invitationId } = await insertInvitation(tx, staffId, actor.userId);
    const emailId = await enqueueInvitationEmail(tx, { to: person.email, inviter: actor.name, token, invitationId });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "staff.invite_resent",
      entityType: "staff",
      entityId: staffId,
      after: { invitationId },
    });
    return { staffId, invitationId, token, emailId };
  });
  await drainAfterCommit([created.emailId]);
  return created;
}

export async function revokeInvite(actor: Viewer, staffId: string): Promise<void> {
  await withTransaction(async (tx) => {
    requireHr(actor);
    const open = await openInvitation(tx, staffId);
    if (!open) throw new DomainError("NOT_FOUND", "No pending invitation");
    await tx.update(invitations).set({ revokedAt: getClock().now() }).where(eq(invitations.id, open.id));
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "staff.invite_revoked",
      entityType: "staff",
      entityId: staffId,
      after: { invitationId: open.id },
    });
  });
}

export type InvitationView = { name: string; email: string };

type InvitationRow = {
  id: string;
  staff_id: string;
  // Raw drizzle queries return timestamps as strings.
  expires_at: string | Date;
  accepted_at: string | Date | null;
  revoked_at: string | Date | null;
  name: string;
  email: string;
  staff_status: string;
};

const isUsable = (row: InvitationRow | undefined, now: Date): row is InvitationRow =>
  !!row && !row.accepted_at && !row.revoked_at && new Date(row.expires_at) > now && row.staff_status === "invited";

/** Name and email for a valid token, else null. Unknown, expired, used and revoked look the same. */
export async function lookupInvitation(token: string): Promise<InvitationView | null> {
  const result = await withTransaction((tx) =>
    tx.execute<InvitationRow>(sql`
      SELECT i.id, i.staff_id, i.expires_at, i.accepted_at, i.revoked_at, u.name, u.email, s.status AS staff_status
      FROM invitations i
      JOIN staff s ON s.user_id = i.staff_id
      JOIN "user" u ON u.id = i.staff_id
      WHERE i.token_hash = ${hashToken(token)}
    `),
  );
  const row = result.rows[0];
  return isUsable(row, getClock().now()) ? { name: row.name, email: row.email } : null;
}

export type AcceptFailure = "throttled" | "invalid_link" | "invalid_password";

export const passwordSchema = z.string().min(12, "Use at least 12 characters").max(128, "Use at most 128 characters");

/** Counts this attempt and reports whether the address is over its budget. */
async function throttled(ip: string): Promise<boolean> {
  const now = getClock().now();
  const since = new Date(now.getTime() - THROTTLE_WINDOW_MINUTES * 60_000);
  const key = `invite:${ip}`;
  return withTransaction(async (tx) => {
    await tx.insert(throttleEvents).values({ key, createdAt: now.toISOString() });
    const result = await tx.execute<{ count: string }>(
      sql`SELECT count(*) AS count FROM throttle_events WHERE key = ${key} AND created_at > ${since.toISOString()}::timestamptz`,
    );
    return Number(result.rows[0]?.count ?? 0) > THROTTLE_MAX_ATTEMPTS;
  });
}

/**
 * Sets the password and activates the account. The caller signs the person in afterwards
 * (through Better Auth, so the cookie is set) using the returned email.
 */
export async function acceptInvitation({
  token,
  password,
  confirmation,
  ip,
}: {
  token: string;
  password: string;
  confirmation: string;
  ip: string;
}): Promise<{ ok: true; email: string; userId: string } | { ok: false; reason: AcceptFailure; message: string }> {
  if (await throttled(ip)) {
    return { ok: false, reason: "throttled", message: "Too many attempts. Try again later." };
  }
  const checked = passwordSchema.safeParse(password);
  if (!checked.success) {
    return { ok: false, reason: "invalid_password", message: checked.error.issues[0]!.message };
  }
  if (password !== confirmation) {
    return { ok: false, reason: "invalid_password", message: "The passwords do not match" };
  }
  const invalid = {
    ok: false,
    reason: "invalid_link",
    message: "This invitation link is no longer valid. Ask HR for a new one.",
  } as const;

  const context = await getAuth().$context;
  const passwordHash = await context.password.hash(password);
  const outcome = await withTransaction(async (tx) => {
    const locked = await tx.execute<InvitationRow>(sql`
      SELECT i.id, i.staff_id, i.expires_at, i.accepted_at, i.revoked_at, u.name, u.email, s.status AS staff_status
      FROM invitations i
      JOIN staff s ON s.user_id = i.staff_id
      JOIN "user" u ON u.id = i.staff_id
      WHERE i.token_hash = ${hashToken(token)}
      FOR UPDATE OF i
    `);
    const row = locked.rows[0];
    const now = getClock().now();
    if (!isUsable(row, now)) return null;
    await tx.insert(account).values({
      id: crypto.randomUUID(),
      accountId: row.staff_id,
      providerId: "credential",
      userId: row.staff_id,
      password: passwordHash,
      createdAt: now,
      updatedAt: now,
    });
    await tx.update(user).set({ emailVerified: true, updatedAt: now }).where(eq(user.id, row.staff_id));
    await tx
      .update(staff)
      .set({ status: "active", activatedAt: now, version: sql`${staff.version} + 1` })
      .where(eq(staff.userId, row.staff_id));
    await tx.update(invitations).set({ acceptedAt: now }).where(eq(invitations.id, row.id));
    await writeAudit(tx, {
      actorId: row.staff_id,
      action: "staff.activated",
      entityType: "staff",
      entityId: row.staff_id,
      before: { status: "invited" },
      after: { status: "active" },
    });
    return { email: row.email, userId: row.staff_id };
  });
  return outcome ? { ok: true, ...outcome } : invalid;
}

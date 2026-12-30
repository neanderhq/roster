import "server-only";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { getAuth } from "@/lib/auth/server";
import { createResetToken, endResetLinks } from "@/lib/auth/recovery";
import { hashToken, invitationToken } from "@/lib/auth/tokens";
import { writeAudit } from "@/lib/audit";
import { getClock } from "@/lib/clock";
import { withTransaction, type Tx } from "@/lib/db/tx";
import { account, balanceAdjustments, companySettings, departments, invitations, leaveEntitlements, leaveRequests, session, staff, throttleEvents, user, verification } from "@/lib/db/schema";
import { appLink } from "@/lib/email/links";
import { dropQueuedEmail, drainAfterCommit, enqueueEmail } from "@/lib/email/outbox";
import { deliverySql, emailIsOff, invitationKey, type Delivery } from "@/lib/email/state";
import { getEnv } from "@/lib/env";
import { DomainError, mapPgError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { lockHolidays } from "@/features/leave/approver";
import { loadEmployment } from "@/features/leave/core";
import { closeLeaverLeave } from "@/features/leave/leaver";
import { setEntitlementIn } from "@/features/balances/service";
import { defaultFor, partYear } from "@/lib/allowance";
import { formatDay } from "@/lib/dates/format";
import type { IsoDate } from "@/lib/dates/iso";
import { onWorkingDaysChanged } from "@/features/leave/holiday-hook";
import type { Viewer } from "@/lib/authz/viewer";
import {
  deactivateSchema,
  departmentNameSchema,
  inviteInputSchema,
  reactivateSchema,
  updateStaffSchema,
  type InviteInput,
} from "./schema";

export { inviteInputSchema, updateStaffSchema, departmentNameSchema };
export type { InviteInput };

export const INVITE_TTL_DAYS = 7;
export const THROTTLE_WINDOW_MINUTES = 15;
export const THROTTLE_MAX_ATTEMPTS = 10;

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

export async function insertInvitation(tx: Tx, staffId: string, invitedBy: string | null) {
  const id = crypto.randomUUID();
  const token = invitationToken(id, getEnv().BETTER_AUTH_SECRET);
  const now = getClock().now();
  await tx
    .insert(invitations)
    .values({
      id,
      staffId,
      tokenHash: hashToken(token),
      invitedBy,
      expiresAt: addDays(now, INVITE_TTL_DAYS),
      createdAt: now,
    });
  return { token, invitationId: id };
}

export async function enqueueInvitationEmail(
  tx: Tx,
  { to, inviter, token, invitationId }: { to: string; inviter: string; token: string; invitationId: string },
) {
  return enqueueEmail(tx, {
    kind: "invitation",
    to,
    payload: { inviter, link: appLink(`/invite/${token}`) },
    idempotencyKey: invitationKey(invitationId),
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
  { sendEmail = true, audit = true }: { sendEmail?: boolean; audit?: boolean } = {},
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

  await requireOpenDepartment(tx, input.departmentId);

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
    jobTitle: input.jobTitle || null,
    ...(input.workingWeekdays ? { workingWeekdays: input.workingWeekdays } : {}),
    startDate: input.startDate ?? null,
  });
  const { token, invitationId } = await insertInvitation(tx, userId, actor?.userId ?? null);
  const emailId = sendEmail
    ? await enqueueInvitationEmail(tx, { to: input.email, inviter: actor?.name ?? "Roster", token, invitationId })
    : null;
  if (audit) {
    await writeAudit(tx, {
      actorId: actor?.userId ?? null,
      action: "staff.invited",
      entityType: "staff",
      entityId: userId,
      after: { role: input.role, status: "invited", departmentId: input.departmentId ?? null, managerId: input.managerId ?? null },
    });
  }
  return { staffId: userId, invitationId, token, emailId };
}

const emailTaken = () => new DomainError("DUPLICATE", "Someone on the staff list already uses this email", { email: ["Someone on the staff list already uses this email"] });

export async function inviteStaff(actor: Viewer, input: InviteInput): Promise<CreatedInvite> {
  const created = await withTransaction((tx) => createInvite(tx, actor, input)).catch((error: unknown) => {
    if (mapPgError(error)?.code === "DUPLICATE") throw emailTaken();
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

/** The link stops working, and an email with it that has not gone out yet never does. */
async function closeInvitation(tx: Tx, id: string) {
  await tx.update(invitations).set({ revokedAt: getClock().now() }).where(eq(invitations.id, id));
  await dropQueuedEmail(tx, invitationKey(id));
}

export type InvitationResult = { staffId: string; name: string; delivery: Delivery };

/** What HR is told after inviting: whether the email really went out. */
export async function invitationResult(created: CreatedInvite): Promise<InvitationResult> {
  const [row] = await withTransaction((tx) =>
    tx.select({ name: user.name, delivery: deliverySql(sql`${created.invitationId}`) }).from(user).where(eq(user.id, created.staffId)).limit(1),
  );
  return { staffId: created.staffId, name: row?.name ?? "", delivery: row?.delivery ?? "unsent" };
}

/**
 * The working link of an invitation whose email did not go out, for HR to send themself. An invitation
 * made before links could be shown again is replaced by one with a new link. Never logged.
 */
export async function invitationLink(actor: Viewer, staffId: string): Promise<string> {
  requireHr(actor);
  return withTransaction(async (tx) => {
    const open = await openInvitation(tx, staffId);
    const now = getClock().now();
    const [row] = open
      ? await tx
          .select({ tokenHash: invitations.tokenHash, expiresAt: invitations.expiresAt, status: staff.status, delivery: deliverySql(sql`${invitations.id}`) })
          .from(invitations)
          .innerJoin(staff, eq(staff.userId, invitations.staffId))
          .where(eq(invitations.id, open.id))
      : [];
    if (!open || !row || row.status !== "invited" || row.expiresAt <= now) throw new DomainError("CONFLICT", "This invitation no longer works. Make a new one.");
    if (row.delivery === "sent") throw new DomainError("CONFLICT", "The invitation was sent by email. Resend it if it did not arrive.");
    let invitationId = open.id;
    let token = invitationToken(open.id, getEnv().BETTER_AUTH_SECRET);
    if (hashToken(token) !== row.tokenHash) {
      await closeInvitation(tx, open.id);
      ({ token, invitationId } = await insertInvitation(tx, staffId, actor.userId));
    }
    await writeAudit(tx, { actorId: actor.userId, action: "staff.invite_link_copied", entityType: "staff", entityId: staffId, after: { invitationId } });
    return appLink(`/invite/${token}`);
  });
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
    if (open) await closeInvitation(tx, open.id);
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
    await closeInvitation(tx, open.id);
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "staff.invite_revoked",
      entityType: "staff",
      entityId: staffId,
      after: { invitationId: open.id },
    });
  });
}

/**
 * Takes someone who never accepted their invitation off the staff list, for good. Refused once
 * anything hangs on them: a password, people who report to them, leave or a balance change.
 */
export async function removeInvited(actor: Viewer, input: { userId: string; version: number }): Promise<void> {
  requireHr(actor);
  await withTransaction(async (tx) => {
    const current = await lockPerson(tx, input.userId);
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if (current.version !== input.version) throw new DomainError("STALE", "Someone else changed this person");
    const [credential] = await tx.select({ id: account.id }).from(account).where(eq(account.userId, input.userId)).limit(1);
    const [report] = await tx.select({ id: staff.userId }).from(staff).where(eq(staff.managerId, input.userId)).limit(1);
    const [leave] = await tx.select({ id: leaveRequests.id }).from(leaveRequests).where(eq(leaveRequests.employeeId, input.userId)).limit(1);
    const [adjustment] = await tx.select({ id: balanceAdjustments.id }).from(balanceAdjustments).where(eq(balanceAdjustments.staffId, input.userId)).limit(1);
    if (current.status !== "invited" || credential) throw new DomainError("INVALID", `${current.name} has joined already. Deactivate them instead.`);
    if (report) throw new DomainError("INVALID", `People report to ${current.name}. Give them another manager first.`);
    if (leave || adjustment) throw new DomainError("INVALID", `${current.name} has leave or a balance change on record. Deactivate them instead.`);
    // Written first: the row stays readable after the person is gone.
    await writeAudit(tx, { actorId: actor.userId, action: "staff.removed", entityType: "staff", entityId: input.userId, before: { name: current.name, role: current.role, status: "invited" } });
    await tx.delete(leaveEntitlements).where(eq(leaveEntitlements.staffId, input.userId));
    const removed = await tx.delete(invitations).where(eq(invitations.staffId, input.userId)).returning({ id: invitations.id });
    for (const { id } of removed) await dropQueuedEmail(tx, invitationKey(id));
    await tx.delete(verification).where(eq(verification.value, input.userId));
    await tx.delete(session).where(eq(session.userId, input.userId));
    await tx.delete(staff).where(eq(staff.userId, input.userId));
    await tx.delete(user).where(eq(user.id, input.userId));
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

export async function activateStaffPassword(tx: Tx, staffId: string, passwordHash: string, now: Date) {
  await tx.insert(account).values({
    id: crypto.randomUUID(),
    accountId: staffId,
    providerId: "credential",
    userId: staffId,
    password: passwordHash,
    createdAt: now,
    updatedAt: now,
  });
  await tx.update(user).set({ emailVerified: true, updatedAt: now }).where(eq(user.id, staffId));
  await tx.update(staff)
    .set({ status: "active", activatedAt: now, version: sql`${staff.version} + 1` })
    .where(eq(staff.userId, staffId));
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
    await activateStaffPassword(tx, row.staff_id, passwordHash, now);
    await tx.update(invitations).set({ acceptedAt: now }).where(eq(invitations.id, row.id));
    // They joined with a copied link: the email with the same one has nothing left to say.
    await dropQueuedEmail(tx, invitationKey(row.id));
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

// ---------------------------------------------------------------------------------------
// Editing people and departments
// ---------------------------------------------------------------------------------------

export type EditableStaff = {
  name: string;
  email: string;
  jobTitle: string | null;
  departmentId: string | null;
  managerId: string | null;
  role: string;
  workingWeekdays: string;
  startDate: string | null;
};

async function lockPerson(tx: Tx, userId: string) {
  const [row] = await tx
    .select({
      name: user.name,
      email: user.email,
      role: user.role,
      jobTitle: staff.jobTitle,
      departmentId: staff.departmentId,
      managerId: staff.managerId,
      workingWeekdays: staff.workingWeekdays,
      startDate: staff.startDate,
      status: staff.status,
      version: staff.version,
    })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .where(eq(staff.userId, userId))
    .limit(1)
    .for("update", { of: staff });
  return row;
}

/** Turns a trigger failure into a message that names the person involved. */
function explainStaffError(error: unknown, subject: string): never {
  const mapped = mapPgError(error);
  if (mapped?.code === "DUPLICATE") throw emailTaken();
  if (mapped?.code === "MANAGER_LOOP") {
    throw new DomainError("MANAGER_LOOP", `This would make ${subject} manage someone who manages ${subject}.`, {
      managerId: ["Choose someone who does not report to this person"],
    });
  }
  if (mapped?.code === "MANAGER_ROLE") {
    throw new DomainError("MANAGER_ROLE", "A manager must have the manager or HR admin role", {
      managerId: ["Choose a manager or HR admin"],
    });
  }
  throw mapped ?? error;
}

const EDITABLE_KEYS = ["name", "email", "jobTitle", "departmentId", "managerId", "role", "workingWeekdays", "startDate"] as const;

/**
 * An allowance that still is what the old start date gave follows the new one. One that HR set
 * by hand stays. Refused when leave lies before the new first day, or when days are missing.
 */
async function onStartDateChanged(tx: Tx, actor: Viewer, staffId: string, before: string | null, after: string | null): Promise<void> {
  const refuse = (message: string) => new DomainError("INVALID", message, { startDate: [message] });
  if (after) {
    const [earlier] = await tx
      .select({ start: leaveRequests.startDate })
      .from(leaveRequests)
      .where(and(eq(leaveRequests.employeeId, staffId), inArray(leaveRequests.status, ["pending", "approved"]), lt(leaveRequests.startDate, after)))
      .orderBy(leaveRequests.startDate)
      .limit(1);
    if (earlier) throw refuse(`There is leave before this day, from ${formatDay(earlier.start as IsoDate)} ${earlier.start.slice(0, 4)}`);
  }
  const [settings] = await tx.select({ defaultAnnualAllowance: companySettings.defaultAnnualAllowance, allowanceHistory: companySettings.allowanceHistory }).from(companySettings).limit(1);
  const rows = await tx.select({ year: leaveEntitlements.year, days: leaveEntitlements.annualAllowance }).from(leaveEntitlements).where(eq(leaveEntitlements.staffId, staffId)).orderBy(leaveEntitlements.year);
  for (const { year, days } of rows) {
    const usual = defaultFor(settings!, year);
    const next = partYear(usual, year, after);
    if (days !== partYear(usual, year, before) || days === next) continue;
    await setEntitlementIn(tx, actor, { staffId, year, annualAllowance: next }).catch((error: unknown) => {
      if (error instanceof DomainError && error.code === "NEGATIVE_BALANCE") throw refuse(`The allowance for ${year} would be ${next}, and more days are already taken or planned`);
      throw error;
    });
  }
}

export async function updateStaff(actor: Viewer, rawInput: unknown): Promise<{ version: number; emailChanged: boolean }> {
  requireHr(actor);
  const parsed = updateStaffSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;

  let emailId: string | null = null;
  let recounted: string[] = [];
  const outcome = await withTransaction(async (tx) => {
    emailId = null;
    recounted = [];
    // Requests take the holiday lock before they touch the person, so a change that reaches leave must too.
    const employment = await loadEmployment(tx, input.userId);
    if ((input.workingWeekdays ?? employment.weekdays) !== employment.weekdays || (input.startDate !== undefined && input.startDate !== employment.startDate)) await lockHolidays(tx, "exclusive");
    const current = await lockPerson(tx, input.userId);
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if (current.version !== input.version) {
      throw new DomainError("STALE", "Someone else changed this person", undefined, {
        current: { ...pick(current), version: current.version },
      });
    }
    if (input.departmentId !== current.departmentId) await requireOpenDepartment(tx, input.departmentId);
    const before = pick(current);
    const after: EditableStaff = {
      name: input.name,
      email: input.email,
      jobTitle: input.jobTitle || null,
      departmentId: input.departmentId,
      managerId: input.managerId,
      role: input.role,
      workingWeekdays: input.workingWeekdays ?? current.workingWeekdays,
      startDate: input.startDate === undefined ? current.startDate : input.startDate,
    };
    const changed = EDITABLE_KEYS.filter((key) => before[key] !== after[key]);
    if (changed.length === 0) return { version: current.version, emailChanged: false };

    try {
      const now = getClock().now();
      // Role first: a person promoted to manager can be given reports in the same save.
      if (changed.some((key) => key === "name" || key === "email" || key === "role")) {
        await tx.update(user).set({ name: after.name, email: after.email, role: after.role, updatedAt: now }).where(eq(user.id, input.userId));
      }
      const [updated] = await tx
        .update(staff)
        .set({
          jobTitle: after.jobTitle,
          departmentId: after.departmentId,
          managerId: after.managerId,
          workingWeekdays: after.workingWeekdays,
          startDate: after.startDate,
          version: sql`${staff.version} + 1`,
        })
        .where(and(eq(staff.userId, input.userId), eq(staff.version, input.version)))
        .returning({ version: staff.version });
      if (!updated) throw new DomainError("STALE", "Someone else changed this person");

      const emailChanged = before.email !== after.email;
      if (emailChanged) {
        const open = await openInvitation(tx, input.userId);
        if (open) await closeInvitation(tx, open.id);
        // Reset links are tied to the old address; sessions must start again with the new one.
        await tx.delete(verification).where(eq(verification.value, input.userId));
        await tx.delete(session).where(eq(session.userId, input.userId));
        if (current.status === "invited") {
          const invite = await insertInvitation(tx, input.userId, actor.userId);
          emailId = await enqueueInvitationEmail(tx, {
            to: after.email,
            inviter: actor.name,
            token: invite.token,
            invitationId: invite.invitationId,
          });
        }
      }
      await writeAudit(tx, {
        actorId: actor.userId,
        action: "staff.updated",
        entityType: "staff",
        entityId: input.userId,
        before: Object.fromEntries(changed.map((key) => [key, before[key]])),
        after: Object.fromEntries(changed.map((key) => [key, after[key]])),
      });
      if (before.startDate !== after.startDate) await onStartDateChanged(tx, actor, input.userId, before.startDate, after.startDate);
      if (before.workingWeekdays !== after.workingWeekdays) recounted = await onWorkingDaysChanged(tx, input.userId, actor.userId);
      return { version: updated.version, emailChanged };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      return explainStaffError(error, before.name);
    }
  });
  await drainAfterCommit([emailId, ...recounted]);
  return outcome;
}

function pick(row: EditableStaff): EditableStaff {
  return {
    name: row.name,
    email: row.email,
    jobTitle: row.jobTitle,
    departmentId: row.departmentId,
    managerId: row.managerId,
    workingWeekdays: row.workingWeekdays,
    startDate: row.startDate,
    role: row.role,
  };
}

/** Nobody is added to an archived department. */
export async function requireOpenDepartment(tx: Tx, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const [row] = await tx.select({ archivedAt: departments.archivedAt }).from(departments).where(eq(departments.id, id)).limit(1).for("share");
  if (row?.archivedAt) throw new DomainError("INVALID", "This department is archived", { departmentId: ["This department is archived. Choose another one"] });
}

/** Archives a department or brings it back. Repeating it changes nothing. */
export async function setDepartmentArchived(actor: Viewer, input: { id: string; archived: boolean }): Promise<void> {
  requireHr(actor);
  await withTransaction(async (tx) => {
    const [current] = await tx.select().from(departments).where(eq(departments.id, input.id)).limit(1).for("update");
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if ((current.archivedAt !== null) === input.archived) return;
    await tx.update(departments).set({ archivedAt: input.archived ? getClock().now().toISOString() : null, version: sql`${departments.version} + 1` }).where(eq(departments.id, input.id));
    await writeAudit(tx, { actorId: actor.userId, action: input.archived ? "department.archived" : "department.restored", entityType: "department", entityId: input.id, before: { name: current.name, archived: !input.archived }, after: { name: current.name, archived: input.archived } });
  });
}

export async function createDepartment(actor: Viewer, name: string): Promise<{ id: string }> {
  requireHr(actor);
  const parsed = departmentNameSchema.safeParse(name);
  if (!parsed.success) throw validationError(new z.ZodError(parsed.error.issues.map((i) => ({ ...i, path: ["name"] }))));
  return withTransaction(async (tx) => {
    try {
      const [row] = await tx.insert(departments).values({ name: parsed.data }).returning({ id: departments.id });
      await writeAudit(tx, {
        actorId: actor.userId,
        action: "department.created",
        entityType: "department",
        entityId: row!.id,
        after: { name: parsed.data },
      });
      return { id: row!.id };
    } catch (error) {
      const mapped = mapPgError(error);
      if (mapped?.code === "DUPLICATE") {
        throw new DomainError("DUPLICATE", "A department with this name already exists", { name: ["Already in use"] });
      }
      throw error;
    }
  });
}

export async function renameDepartment(actor: Viewer, input: { id: string; version: number; name: string }): Promise<{ version: number }> {
  requireHr(actor);
  const parsed = departmentNameSchema.safeParse(input.name);
  if (!parsed.success) throw validationError(new z.ZodError(parsed.error.issues.map((i) => ({ ...i, path: ["name"] }))));
  return withTransaction(async (tx) => {
    const [current] = await tx.select().from(departments).where(eq(departments.id, input.id)).limit(1).for("update");
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if (current.version !== input.version) {
      throw new DomainError("STALE", "Someone else changed this department", undefined, {
        current: { name: current.name, version: current.version },
      });
    }
    try {
      await tx
        .update(departments)
        .set({ name: parsed.data, version: sql`${departments.version} + 1` })
        .where(eq(departments.id, input.id));
    } catch (error) {
      if (mapPgError(error)?.code === "DUPLICATE") {
        throw new DomainError("DUPLICATE", "A department with this name already exists", { name: ["Already in use"] });
      }
      throw error;
    }
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "department.renamed",
      entityType: "department",
      entityId: input.id,
      before: { name: current.name },
      after: { name: parsed.data },
    });
    return { version: current.version + 1 };
  });
}

export async function deleteDepartment(actor: Viewer, id: string): Promise<void> {
  requireHr(actor);
  await withTransaction(async (tx) => {
    const [current] = await tx.select().from(departments).where(eq(departments.id, id)).limit(1).for("update");
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    const [used] = await tx.select({ id: staff.userId }).from(staff).where(eq(staff.departmentId, id)).limit(1);
    if (used) {
      throw new DomainError("IN_USE", `${current.name} still has people in it. Move them first.`);
    }
    await tx.delete(departments).where(eq(departments.id, id));
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "department.deleted",
      entityType: "department",
      entityId: id,
      before: { name: current.name },
    });
  });
}

// ---------------------------------------------------------------------------------------
// Deactivation and reactivation
// ---------------------------------------------------------------------------------------

export type AccessResult = { version: number; warning: string | null };

/**
 * Bans or unbans through Better Auth's server API; if that fails, writes the same columns
 * directly. Returns a warning only when both fail. Access stays blocked regardless, because
 * `getViewer()` checks `staff.status`.
 */
async function setBan(userId: string, ban: { reason: string } | null, requestHeaders?: Headers): Promise<string | null> {
  try {
    const api = getAuth().api;
    if (ban) {
      await api.banUser({ body: { userId, banReason: ban.reason }, headers: requestHeaders });
      await api.revokeUserSessions({ body: { userId }, headers: requestHeaders });
    } else {
      await api.unbanUser({ body: { userId }, headers: requestHeaders });
    }
    return null;
  } catch {
    try {
      await withTransaction(async (tx) => {
        await tx
          .update(user)
          .set({ banned: ban !== null, banReason: ban?.reason ?? null, banExpires: null, updatedAt: getClock().now() })
          .where(eq(user.id, userId));
        if (ban) await tx.delete(session).where(eq(session.userId, userId));
      });
      return null;
    } catch {
      logger.error("staff.ban_failed", { userId });
      return ban
        ? "The person is deactivated and cannot get in, but their sessions could not be ended automatically."
        : "The person is reactivated, but their account ban could not be lifted. Try again.";
    }
  }
}

export async function deactivateStaff(actor: Viewer, rawInput: unknown, requestHeaders?: Headers): Promise<AccessResult & { closedLeave: number }> {
  requireHr(actor);
  const parsed = deactivateSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;

  let outbox: string[] = [];
  const { version, closedLeave } = await withTransaction(async (tx) => {
    outbox = [];
    // Nobody can send or decide a request while their leave is being closed.
    await lockHolidays(tx, "exclusive");
    const current = await lockPerson(tx, input.userId);
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if (current.version !== input.version) {
      throw new DomainError("STALE", "Someone else changed this person", undefined, { current: { ...pick(current), version: current.version } });
    }
    if (current.status === "deactivated") throw new DomainError("INVALID", `${current.name} is already deactivated`);

    const reports = await tx
      .select({ id: staff.userId })
      .from(staff)
      .where(and(eq(staff.managerId, input.userId), sql`${staff.status} <> 'deactivated'`));
    const required = new Set(reports.map((report) => report.id));
    const given = new Map(input.reassign.map((item) => [item.reportId, item.newManagerId]));
    if (given.size !== input.reassign.length || [...given.keys()].some((id) => !required.has(id)) || [...required].some((id) => !given.has(id))) {
      throw new DomainError("INVALID", `Choose a new manager for every direct report of ${current.name}`, {
        reassign: ["Every direct report needs a new manager, or none"],
      });
    }
    for (const newManagerId of new Set(given.values())) {
      if (newManagerId === null) continue;
      const [candidate] = await tx
        .select({ status: staff.status })
        .from(staff)
        .where(eq(staff.userId, newManagerId))
        .limit(1);
      if (newManagerId === input.userId || !candidate || candidate.status === "deactivated") {
        throw new DomainError("INVALID", "Choose an active manager", { reassign: ["Choose an active manager"] });
      }
    }

    try {
      for (const [reportId, newManagerId] of given) {
        await tx
          .update(staff)
          .set({ managerId: newManagerId, version: sql`${staff.version} + 1` })
          .where(eq(staff.userId, reportId));
      }
      const now = getClock().now();
      const [updated] = await tx
        .update(staff)
        .set({ status: "deactivated", deactivatedAt: now, deactivationReason: input.reason, version: sql`${staff.version} + 1` })
        .where(eq(staff.userId, input.userId))
        .returning({ version: staff.version });
      const open = await openInvitation(tx, input.userId);
      if (open) await closeInvitation(tx, open.id);
      await endResetLinks(tx, input.userId);
      await tx.delete(session).where(eq(session.userId, input.userId));
      const leave = await closeLeaverLeave(tx, input.userId, actor);
      outbox = leave.outbox;
      await writeAudit(tx, {
        actorId: actor.userId,
        action: "staff.deactivated",
        entityType: "staff",
        entityId: input.userId,
        before: { status: current.status },
        after: { status: "deactivated", reason: input.reason, reassigned: input.reassign, closedLeave: leave.closed },
      });
      return { version: updated!.version, closedLeave: leave.closed };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      const mapped = mapPgError(error);
      if (mapped?.code === "LAST_HR_ADMIN") {
        throw new DomainError("LAST_HR_ADMIN", `${current.name} is the last active HR admin and cannot be deactivated`);
      }
      throw mapped ?? error;
    }
  });
  await drainAfterCommit(outbox);
  const warning = await setBan(input.userId, { reason: input.reason }, requestHeaders);
  return { version, warning, closedLeave };
}

/**
 * While email is off, "Forgot password?" cannot reach anyone, so HR passes on the link instead. The password
 * stays as it is until the person uses it. HR admins can do this for each other, as they can already change
 * anyone's access; for themselves there is "Change password", which asks for the current one. Never logged.
 */
export async function passwordLink(actor: Viewer, staffId: string): Promise<string> {
  requireHr(actor);
  if (!emailIsOff()) throw new DomainError("INVALID", "Email is set up. They can use \"Forgot password?\" on the sign-in page.");
  if (actor.userId === staffId) throw new DomainError("INVALID", "Change your own password from your account.");
  return withTransaction(async (tx) => {
    const person = await lockPerson(tx, staffId);
    if (!person) throw new DomainError("NOT_FOUND", "Not found");
    const [credential] = await tx.select({ id: account.id }).from(account).where(and(eq(account.userId, staffId), eq(account.providerId, "credential"))).limit(1);
    if (person.status !== "active" || !credential) throw new DomainError("INVALID", `${person.name} has no password to reset`);
    const token = await createResetToken(tx, staffId);
    await writeAudit(tx, { actorId: actor.userId, action: "staff.password_link_made", entityType: "staff", entityId: staffId });
    return appLink("/reset-password", { token });
  });
}

export async function reactivateStaff(actor: Viewer, rawInput: unknown, requestHeaders?: Headers): Promise<AccessResult & { invited: boolean }> {
  requireHr(actor);
  const parsed = reactivateSchema.safeParse(rawInput);
  if (!parsed.success) throw validationError(parsed.error);
  const input = parsed.data;

  let emailId: string | null = null;
  const outcome = await withTransaction(async (tx) => {
    const current = await lockPerson(tx, input.userId);
    if (!current) throw new DomainError("NOT_FOUND", "Not found");
    if (current.version !== input.version) {
      throw new DomainError("STALE", "Someone else changed this person", undefined, { current: { ...pick(current), version: current.version } });
    }
    if (current.status !== "deactivated") throw new DomainError("INVALID", `${current.name} is not deactivated`);
    const [credential] = await tx
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, input.userId), eq(account.providerId, "credential")))
      .limit(1);
    const status = credential ? "active" : "invited";
    const now = getClock().now();
    const [updated] = await tx
      .update(staff)
      .set({
        status,
        deactivatedAt: null,
        deactivationReason: null,
        invitedAt: credential ? undefined : now,
        version: sql`${staff.version} + 1`,
      })
      .where(eq(staff.userId, input.userId))
      .returning({ version: staff.version });
    if (!credential) {
      const invite = await insertInvitation(tx, input.userId, actor.userId);
      emailId = await enqueueInvitationEmail(tx, {
        to: current.email,
        inviter: actor.name,
        token: invite.token,
        invitationId: invite.invitationId,
      });
    }
    await writeAudit(tx, {
      actorId: actor.userId,
      action: "staff.reactivated",
      entityType: "staff",
      entityId: input.userId,
      before: { status: "deactivated" },
      after: { status },
    });
    return { version: updated!.version, invited: !credential };
  });
  await drainAfterCommit([emailId]);
  const warning = await setBan(input.userId, null, requestHeaders);
  return { ...outcome, warning };
}

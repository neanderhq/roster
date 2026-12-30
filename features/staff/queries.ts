import "server-only";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getClock } from "@/lib/clock";
import { personChoice } from "@/features/directory/choice";
import { db } from "@/lib/db/client";
import { deliverySql } from "@/lib/email/state";
import { auditLog, departments, invitations, staff, user } from "@/lib/db/schema";

/** Departments to choose from in a form: archived ones only when `keep` names it, because the person is in it. */
export async function departmentChoices(keep?: string | null) {
  const rows = await db().select({ id: departments.id, name: departments.name, archivedAt: departments.archivedAt }).from(departments).orderBy(departments.name);
  return rows.filter((row) => !row.archivedAt || row.id === keep).map(({ id, name, archivedAt }) => ({ id, name: archivedAt ? `${name} (archived)` : name }));
}

/** Departments to filter by: archived ones last, and only while someone is in them. */
export async function departmentFilters() {
  const rows = await db()
    .select({ id: departments.id, name: departments.name, archivedAt: departments.archivedAt, people: count(staff.userId) })
    .from(departments)
    .leftJoin(staff, eq(staff.departmentId, departments.id))
    .groupBy(departments.id)
    .orderBy(sql`${departments.archivedAt} IS NOT NULL`, departments.name);
  return rows.filter((row) => !row.archivedAt || row.people > 0).map(({ id, name, archivedAt }) => ({ id, name: archivedAt ? `${name} (archived)` : name }));
}

/** Choices for the invite form. Callers must already have authorized the viewer. */
export async function loadInviteOptions(departmentId?: string | null) {
  const [allDepartments, people] = await Promise.all([
    departmentChoices(departmentId),
    db()
      .select({ ...personChoice, role: user.role })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .where(eq(staff.status, "active"))
      .orderBy(user.name),
  ]);
  return {
    departments: allDepartments,
    managers: people.filter((person) => person.role === "manager" || person.role === "hr_admin"),
  };
}

// ---------------------------------------------------------------------------------------
// One person for HR (callers have already passed the `manageStaff` policy)
// ---------------------------------------------------------------------------------------

export async function loadStaffMember(userId: string) {
  const manager = alias(user, "manager_user");
  const [row] = await db()
    .select({
      id: staff.userId,
      name: user.name,
      email: user.email,
      role: user.role,
      jobTitle: staff.jobTitle,
      departmentId: staff.departmentId,
      managerId: staff.managerId,
      manager: manager.name,
      status: staff.status,
      version: staff.version,
      invitation: invitationState(),
      deactivatedAt: staff.deactivatedAt,
      deactivationReason: staff.deactivationReason,
      workingWeekdays: staff.workingWeekdays,
      startDate: staff.startDate,
    })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .leftJoin(manager, eq(manager.id, staff.managerId))
    .where(eq(staff.userId, userId))
    .limit(1);
  return row ?? null;
}

export type InvitationState = "open" | "expired" | "cancelled";

/** How the newest invitation of someone who has not joined stands. For a query that has `staff`. */
export const invitationState = () => sql<InvitationState | null>`CASE WHEN ${staff.status} = 'invited' THEN COALESCE((
  SELECT CASE WHEN i.revoked_at IS NOT NULL THEN 'cancelled' WHEN i.expires_at <= ${getClock().now().toISOString()}::timestamptz THEN 'expired' ELSE 'open' END
  FROM invitations i WHERE i.staff_id = ${staff.userId} ORDER BY (i.revoked_at IS NULL) DESC, i.created_at DESC, i.id LIMIT 1), 'cancelled') END`;

export async function loadOpenInvitation(userId: string) {
  const [row] = await db()
    .select({ id: invitations.id, expiresAt: invitations.expiresAt, createdAt: invitations.createdAt, delivery: deliverySql(sql`${invitations.id}`) })
    .from(invitations)
    .where(and(eq(invitations.staffId, userId), sql`${invitations.acceptedAt} IS NULL AND ${invitations.revokedAt} IS NULL`))
    .limit(1);
  return row ?? null;
}

export async function loadStaffActivity(userId: string, limit = 25) {
  return db()
    .select({
      id: auditLog.id,
      action: auditLog.action,
      actorName: user.name,
      before: auditLog.before,
      after: auditLog.after,
      createdAt: auditLog.createdAt,
    })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.actorId))
    .where(and(eq(auditLog.entityType, "staff"), eq(auditLog.entityId, userId)))
    .orderBy(desc(auditLog.id))
    .limit(limit);
}

/** Managers and HR admins a person can report to (never the person themself, never deactivated). */
export async function loadManagerChoices(excludeUserId?: string) {
  const people = await db()
    .select({ ...personChoice, role: user.role })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .where(and(sql`${staff.status} <> 'deactivated'`, sql`${user.role} IN ('manager', 'hr_admin')`))
    .orderBy(user.name);
  return people.filter((person) => person.id !== excludeUserId);
}

export async function loadDepartmentsWithCounts() {
  return db()
    .select({ id: departments.id, name: departments.name, version: departments.version, archived: sql<boolean>`${departments.archivedAt} IS NOT NULL`, people: count(staff.userId) })
    .from(departments)
    .leftJoin(staff, eq(staff.departmentId, departments.id))
    .groupBy(departments.id)
    .orderBy(departments.name);
}

export async function loadActiveReports(userId: string) {
  return db()
    .select({ id: staff.userId, name: user.name })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .where(and(eq(staff.managerId, userId), sql`${staff.status} <> 'deactivated'`))
    .orderBy(user.name);
}

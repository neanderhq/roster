import "server-only";
import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { PAGE_SIZE } from "@/components/app/pagination";
import { ROLES } from "@/lib/auth/permissions";
import { db } from "@/lib/db/client";
import { auditLog, departments, invitations, staff, user } from "@/lib/db/schema";

/** Choices for the invite form. Callers must already have authorized the viewer. */
export async function loadInviteOptions() {
  const [allDepartments, people] = await Promise.all([
    db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name),
    db()
      .select({ id: user.id, name: user.name, role: user.role })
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
// Staff list and detail (callers have already passed the `manageStaff` policy)
// ---------------------------------------------------------------------------------------


export const STAFF_SORT_KEYS = ["name", "email", "title", "department", "manager", "role", "status"] as const;
const STATUSES = ["invited", "active", "deactivated"] as const;

export type StaffListParams = {
  q?: string;
  status?: string;
  role?: string;
  departmentId?: string;
  sort: { key: string; dir: "asc" | "desc" };
  page: number;
};

export async function listStaff(params: StaffListParams) {
  const manager = alias(user, "manager_user");
  const conditions: SQL[] = [];
  if (params.q) {
    const pattern = `%${params.q.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(or(ilike(user.name, pattern), ilike(user.email, pattern), ilike(staff.jobTitle, pattern))!);
  }
  if (params.status && (STATUSES as readonly string[]).includes(params.status)) {
    conditions.push(eq(staff.status, params.status as (typeof STATUSES)[number]));
  }
  if (params.role && (ROLES as readonly string[]).includes(params.role)) conditions.push(eq(user.role, params.role));
  if (params.departmentId && /^[0-9a-f-]{36}$/i.test(params.departmentId)) conditions.push(eq(staff.departmentId, params.departmentId));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const sortColumns = {
    name: user.name,
    email: user.email,
    title: staff.jobTitle,
    department: departments.name,
    manager: manager.name,
    role: user.role,
    status: staff.status,
  } as const;
  const column = sortColumns[params.sort.key as keyof typeof sortColumns] ?? user.name;
  const order = params.sort.dir === "desc" ? desc(column) : asc(column);

  const base = () =>
    db()
      .select({
        id: staff.userId,
        name: user.name,
        email: user.email,
        title: staff.jobTitle,
        departmentId: staff.departmentId,
        department: departments.name,
        managerId: staff.managerId,
        manager: manager.name,
        role: user.role,
        status: staff.status,
      })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .leftJoin(departments, eq(departments.id, staff.departmentId))
      .leftJoin(manager, eq(manager.id, staff.managerId))
      .where(where);

  const [rows, [total]] = await Promise.all([
    base()
      .orderBy(order, asc(user.name), asc(staff.userId))
      .limit(PAGE_SIZE)
      .offset((params.page - 1) * PAGE_SIZE),
    db()
      .select({ value: count() })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .where(where),
  ]);
  return { rows, total: total?.value ?? 0 };
}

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
      deactivatedAt: staff.deactivatedAt,
      deactivationReason: staff.deactivationReason,
    })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .leftJoin(manager, eq(manager.id, staff.managerId))
    .where(eq(staff.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function loadOpenInvitation(userId: string) {
  const [row] = await db()
    .select({ id: invitations.id, expiresAt: invitations.expiresAt, createdAt: invitations.createdAt })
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
    .select({ id: user.id, name: user.name, role: user.role })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .where(and(sql`${staff.status} <> 'deactivated'`, sql`${user.role} IN ('manager', 'hr_admin')`))
    .orderBy(user.name);
  return people.filter((person) => person.id !== excludeUserId);
}

export async function loadDepartmentsWithCounts() {
  return db()
    .select({ id: departments.id, name: departments.name, version: departments.version, people: count(staff.userId) })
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

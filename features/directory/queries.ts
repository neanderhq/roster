import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { PAGE_SIZE } from "@/components/app/pagination";
import { ROLES } from "@/lib/auth/permissions";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { departments, staff, user } from "@/lib/db/schema";
import { policies } from "@/lib/authz/policies";
import { relationTo } from "@/lib/authz/relationship";
import type { OrgPerson } from "./org";
import { loadActiveReports } from "@/features/staff/queries";

export const DIRECTORY_SORT_KEYS = ["name", "department", "title"] as const;

export type DirectoryRow = {
  id: string;
  name: string;
  email: string;
  title: string | null;
  department: string | null;
  manager: string | null;
  status?: "invited" | "active" | "deactivated";
};

type StaffStatus = Exclude<DirectoryRow["status"], undefined>;

export type DirectorySearchParams = {
  q?: string;
  departmentId?: string;
  managerId?: string;
  includeDeactivated?: boolean;
  sort: { key: string; dir: "asc" | "desc" };
  page: number;
};

export async function searchDirectory(viewer: Viewer, params: DirectorySearchParams) {
  const managerUser = alias(user, "manager_user");
  const isHr = viewer.role === "hr_admin";
  const visibleStatuses: StaffStatus[] = isHr
    ? params.includeDeactivated && policies.viewDeactivatedStaff.check(viewer)
      ? ["active", "invited", "deactivated"]
      : ["active", "invited"]
    : ["active"];
  const conditions: SQL[] = [inArray(staff.status, visibleStatuses)];

  const term = params.q?.trim().slice(0, 100);
  if (term) {
    const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(or(ilike(user.name, pattern), ilike(user.email, pattern), ilike(staff.jobTitle, pattern))!);
  }
  if (params.departmentId && /^[0-9a-f-]{36}$/i.test(params.departmentId)) conditions.push(eq(staff.departmentId, params.departmentId));
  if (params.managerId && /^[0-9a-f-]{36}$/i.test(params.managerId)) conditions.push(eq(staff.managerId, params.managerId));
  const where = and(...conditions);

  const sortColumns = {
    name: user.name,
    department: departments.name,
    title: staff.jobTitle,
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
        department: departments.name,
        manager: managerUser.name,
        status: staff.status,
      })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .leftJoin(departments, eq(departments.id, staff.departmentId))
      .leftJoin(managerUser, eq(managerUser.id, staff.managerId))
      .where(where);

  const [rows, [total], [titled]] = await Promise.all([
    base()
      .orderBy(order, asc(user.id))
      .limit(PAGE_SIZE)
      .offset((params.page - 1) * PAGE_SIZE),
    db()
      .select({ value: count() })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .where(where),
    db().select({ id: staff.userId }).from(staff).where(and(inArray(staff.status, visibleStatuses), isNotNull(staff.jobTitle))).limit(1),
  ]);

  return {
    rows: rows.map(({ status, ...row }) => (isHr ? { ...row, status } : row)),
    total: total?.value ?? 0,
    /** False while nobody the viewer sees has a title: then the column says nothing. */
    hasTitles: titled !== undefined,
  };
}

export async function loadDirectoryFilters() {
  const [departmentOptions, managerOptions] = await Promise.all([
    db().select({ id: departments.id, name: departments.name }).from(departments).orderBy(departments.name),
    db()
      .select({ id: user.id, name: user.name, role: user.role })
      .from(staff)
      .innerJoin(user, eq(user.id, staff.userId))
      .where(and(eq(staff.status, "active"), inArray(user.role, ["manager", "hr_admin"] as (typeof ROLES)[number][])))
      .orderBy(user.name),
  ]);
  return { departments: departmentOptions, managers: managerOptions };
}

export async function loadDirectoryPerson(personId: string) {
  const managerUser = alias(user, "manager_user");
  const [row] = await db()
    .select({
      id: staff.userId,
      name: user.name,
      email: user.email,
      role: user.role,
      jobTitle: staff.jobTitle,
      department: departments.name,
      managerId: staff.managerId,
      managerName: managerUser.name,
      status: staff.status,
    })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .leftJoin(departments, eq(departments.id, staff.departmentId))
    .leftJoin(managerUser, eq(managerUser.id, staff.managerId))
    .where(eq(staff.userId, personId))
    .limit(1);
  return row ?? null;
}

export async function loadDirectoryProfile(viewer: Viewer, personId: string) {
  const person = await loadDirectoryPerson(personId);
  if (!person || (person.status !== "active" && viewer.role !== "hr_admin")) return null;
  const relation = await relationTo(viewer, person.id);
  const reports = await loadActiveReports(person.id);
  const showLeave = policies.viewLeave.check(viewer, { relation });
  return { person, reports, showLeave };
}

/** Everyone the viewer finds in the directory, with who they report to. Nothing about leave. */
export async function loadOrg(viewer: Viewer): Promise<OrgPerson[]> {
  return db()
    .select({ id: staff.userId, name: user.name, title: staff.jobTitle, department: departments.name, departmentId: staff.departmentId, managerId: staff.managerId })
    .from(staff)
    .innerJoin(user, eq(user.id, staff.userId))
    .leftJoin(departments, eq(departments.id, staff.departmentId))
    .where(inArray(staff.status, viewer.role === "hr_admin" ? ["active", "invited"] : ["active"]))
    .orderBy(asc(user.name), asc(user.id));
}

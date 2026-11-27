import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { policies } from "@/lib/authz/policies";
import type { Viewer } from "@/lib/authz/viewer";
import { db } from "@/lib/db/client";
import { departments, holidays, staff, user } from "@/lib/db/schema";
import type { IsoDate } from "@/lib/dates/iso";
import { DomainError } from "@/lib/errors";
import { monthDays } from "./month";

/**
 * What the calendar may show. There is no field for a note or a reason anywhere in this
 * type, and the query below reads only `v_team_absences`, which has none either.
 */
export type CalendarView = {
  month: string;
  days: IsoDate[];
  holidays: IsoDate[];
  people: Array<{
    id: string;
    name: string;
    department: string | null;
    absences: Array<{ start: IsoDate; end: IsoDate }>;
  }>;
};

/** Who the viewer may see: everyone for HR; otherwise themself, their manager, their peers and their reports. */
async function peopleInScope(viewer: Viewer, departmentId?: string): Promise<string[]> {
  if (viewer.role === "hr_admin") {
    const rows = await db()
      .select({ id: staff.userId })
      .from(staff)
      .where(and(eq(staff.status, "active"), departmentId ? eq(staff.departmentId, departmentId) : undefined));
    return rows.map((row) => row.id);
  }
  const [me] = await db().select({ managerId: staff.managerId }).from(staff).where(eq(staff.userId, viewer.userId)).limit(1);
  const related = [eq(staff.userId, viewer.userId)];
  if (me?.managerId) related.push(eq(staff.userId, me.managerId), eq(staff.managerId, me.managerId));
  if (viewer.role === "manager") related.push(eq(staff.managerId, viewer.userId));
  const rows = await db()
    .select({ id: staff.userId })
    .from(staff)
    .where(and(eq(staff.status, "active"), or(...related)));
  return rows.map((row) => row.id);
}

/**
 * Approved leave in a month for the people the viewer may see. `month` is `YYYY-MM`.
 * `departmentId` narrows HR's view; for others it is ignored, because their scope is
 * already their team.
 */
export async function monthAbsences(viewer: Viewer, input: { month: string; departmentId?: string }): Promise<CalendarView> {
  if (!policies.viewCalendar.check(viewer, viewer.role === "hr_admin" ? "company" : "team")) throw new DomainError("FORBIDDEN", "Not allowed");
  const days = monthDays(input.month);
  const first = days[0]!;
  const last = days.at(-1)!;
  const ids = await peopleInScope(viewer, viewer.role === "hr_admin" ? input.departmentId : undefined);

  const [people, absences, holidayRows] = await Promise.all([
    ids.length === 0
      ? []
      : db()
          .select({ id: user.id, name: user.name, department: departments.name })
          .from(user)
          .innerJoin(staff, eq(staff.userId, user.id))
          .leftJoin(departments, eq(departments.id, staff.departmentId))
          .where(inArray(user.id, ids))
          .orderBy(user.name, user.id),
    ids.length === 0
      ? { rows: [] as Array<Record<string, unknown>> }
      : db().execute(sql`
          SELECT employee_id, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date
          FROM v_team_absences
          WHERE employee_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
            AND start_date <= ${last}::date AND end_date >= ${first}::date
          ORDER BY start_date
        `),
    db().select({ date: holidays.date }).from(holidays).where(and(sql`${holidays.date} >= ${first}::date`, sql`${holidays.date} <= ${last}::date`)),
  ]);

  const byPerson = new Map<string, Array<{ start: IsoDate; end: IsoDate }>>();
  for (const row of absences.rows as Array<Record<string, unknown>>) {
    const list = byPerson.get(String(row.employee_id)) ?? [];
    list.push({ start: String(row.start_date) as IsoDate, end: String(row.end_date) as IsoDate });
    byPerson.set(String(row.employee_id), list);
  }
  return {
    month: input.month,
    days,
    holidays: holidayRows.map((row) => row.date as IsoDate).sort(),
    people: people.map((person) => ({ id: person.id, name: person.name, department: person.department, absences: byPerson.get(person.id) ?? [] })),
  };
}

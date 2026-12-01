import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { departments, staff, user } from "@/lib/db/schema";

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

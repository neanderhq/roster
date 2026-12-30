import "server-only";
import { sql } from "drizzle-orm";
import { staff, user } from "@/lib/db/schema";

/** What a list of people to choose from shows. For a query that has `staff` and `user`. */
export const personChoice = {
  id: user.id,
  name: user.name,
  email: user.email,
  /** Tells two people with a similar name apart. */
  detail: sql<string | null>`COALESCE(NULLIF(${staff.jobTitle}, ''), (SELECT d.name::text FROM departments d WHERE d.id = ${staff.departmentId}))`,
};

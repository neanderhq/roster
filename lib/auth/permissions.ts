import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

/** Shared by the server and the browser client; contains no secrets and no server-only imports. */
export const ac = createAccessControl(defaultStatements);

export const ROLES = ["employee", "manager", "hr_admin"] as const;
export type Role = (typeof ROLES)[number];

export const roles = {
  employee: ac.newRole({ user: [], session: [] }),
  manager: ac.newRole({ user: [], session: [] }),
  hr_admin: ac.newRole({
    user: ["create", "list", "set-role", "ban", "set-password"],
    session: ["list", "revoke"],
  }),
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

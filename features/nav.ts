import type { Role } from "@/lib/auth/permissions";

/**
 * Pages that exist. Later phases flip their flag when the page ships; until then the link
 * is hidden so nobody lands on a 404 from the menu.
 */
export const NAV_FLAGS = {
  dashboard: true,
  myLeave: true,
  calendar: true,
  directory: true,
  approvals: true,
  adminStaff: true,
  adminImport: true,
  adminHolidays: true,
  adminBalances: true,
  adminLeave: true,
  adminSettings: true,
  adminAudit: true,
  adminExports: true,
  adminEmail: true,
} as const satisfies Record<string, boolean>;

type Flag = keyof typeof NAV_FLAGS;
export type NavItem = { label: string; href: string };
export type NavSection = { label: string | null; items: NavItem[] };

type Candidate = { flag: Flag; label: string; href: string; roles: readonly Role[] };

const EVERYONE: readonly Role[] = ["employee", "manager", "hr_admin"];
const APPROVERS: readonly Role[] = ["manager", "hr_admin"];
const HR: readonly Role[] = ["hr_admin"];

const MAIN: Candidate[] = [
  { flag: "dashboard", label: "Dashboard", href: "/", roles: EVERYONE },
  { flag: "myLeave", label: "My leave", href: "/leave", roles: EVERYONE },
  { flag: "calendar", label: "Calendar", href: "/calendar", roles: EVERYONE },
  { flag: "directory", label: "Directory", href: "/directory", roles: EVERYONE },
  { flag: "approvals", label: "Approvals", href: "/approvals", roles: APPROVERS },
];

const ADMIN: Candidate[] = [
  { flag: "adminStaff", label: "Staff", href: "/admin/staff", roles: HR },
  { flag: "adminImport", label: "Import", href: "/admin/import", roles: HR },
  { flag: "adminHolidays", label: "Holidays", href: "/admin/holidays", roles: HR },
  { flag: "adminBalances", label: "Balances", href: "/admin/balances", roles: HR },
  { flag: "adminLeave", label: "Leave overview", href: "/admin/leave", roles: HR },
  { flag: "adminSettings", label: "Settings", href: "/admin/settings", roles: HR },
  { flag: "adminAudit", label: "Audit", href: "/admin/audit", roles: HR },
  { flag: "adminExports", label: "Exports", href: "/admin/exports", roles: HR },
  { flag: "adminEmail", label: "Email", href: "/admin/email", roles: HR },
];

export function navFor(role: Role, flags: Record<Flag, boolean> = NAV_FLAGS): NavSection[] {
  const pick = (candidates: Candidate[]): NavItem[] =>
    candidates
      .filter((c) => flags[c.flag] && c.roles.includes(role))
      .map(({ label, href }) => ({ label, href }));
  const sections: NavSection[] = [{ label: null, items: pick(MAIN) }];
  const admin = pick(ADMIN);
  if (admin.length > 0) sections.push({ label: "Admin", items: admin });
  return sections;
}

export const ROLE_LABELS: Record<Role, string> = { employee: "Employee", manager: "Manager", hr_admin: "HR admin" };

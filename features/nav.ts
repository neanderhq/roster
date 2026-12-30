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
  adminDepartments: true,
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
export type NavSection = { label: string; items: NavItem[] };

type Candidate = { flag: Flag; label: string; href: string; roles: readonly Role[] };

const EVERYONE: readonly Role[] = ["employee", "manager", "hr_admin"];
const APPROVERS: readonly Role[] = ["manager", "hr_admin"];
const HR: readonly Role[] = ["hr_admin"];

const GROUPS: Array<{ label: string; items: Candidate[] }> = [
  {
    label: "Workspace",
    items: [
      { flag: "dashboard", label: "Dashboard", href: "/", roles: EVERYONE },
      { flag: "myLeave", label: "My leave", href: "/leave", roles: EVERYONE },
      { flag: "calendar", label: "Calendar", href: "/calendar", roles: EVERYONE },
      { flag: "directory", label: "Directory", href: "/directory", roles: EVERYONE },
      { flag: "approvals", label: "Approvals", href: "/approvals", roles: APPROVERS },
    ],
  },
  {
    label: "People",
    items: [
      { flag: "adminLeave", label: "Leave overview", href: "/admin/leave", roles: HR },
      { flag: "adminBalances", label: "Balances", href: "/admin/balances", roles: HR },
    ],
  },
];

/**
 * The sections of Settings. "You" belongs to one person and is for everyone; "Workspace" changes
 * something for the whole company and is for HR.
 */
const YOU: NavItem[] = [
  { label: "Profile", href: "/settings/profile" },
  { label: "Password", href: "/settings/password" },
  { label: "Appearance", href: "/settings/appearance" },
];
const WORKSPACE: Candidate[] = [
  { flag: "adminSettings", label: "General", href: "/admin/settings", roles: HR },
  { flag: "adminDepartments", label: "Departments", href: "/admin/departments", roles: HR },
  { flag: "adminHolidays", label: "Holidays", href: "/admin/holidays", roles: HR },
  { flag: "adminExports", label: "Exports", href: "/admin/exports", roles: HR },
  { flag: "adminEmail", label: "Email", href: "/admin/email", roles: HR },
  { flag: "adminAudit", label: "Audit log", href: "/admin/audit", roles: HR },
];

const pick = (candidates: Candidate[], role: Role, flags: Record<Flag, boolean>): NavItem[] =>
  candidates.filter((c) => flags[c.flag] && c.roles.includes(role)).map(({ label, href }) => ({ label, href }));

/** The groups of the main menu. */
export function navFor(role: Role, flags: Record<Flag, boolean> = NAV_FLAGS): NavSection[] {
  return GROUPS.map(({ label, items }) => ({ label, items: pick(items, role, flags) })).filter((section) => section.items.length > 0);
}

/** The sections of Settings in their groups. */
export function settingsFor(role: Role, flags: Record<Flag, boolean> = NAV_FLAGS): NavSection[] {
  return [{ label: "You", items: YOU }, { label: "Workspace", items: pick(WORKSPACE, role, flags) }].filter((section) => section.items.length > 0);
}

export const ROLE_LABELS: Record<Role, string> = { employee: "Employee", manager: "Manager", hr_admin: "HR admin" };

import type { Viewer } from "./viewer";
import type { Relationship } from "./relationship";

/** Pure rules over (viewer, context). One per row of the authorization matrix; no I/O. */
export type Policy<C = void> = { readonly name: string; readonly check: (viewer: Viewer, context: C) => boolean };

const policy = <C = void>(name: string, check: (viewer: Viewer, context: C) => boolean): Policy<C> => ({ name, check });

const isHr = (viewer: Viewer) => viewer.role === "hr_admin";
const isManagerOrHr = (viewer: Viewer) => viewer.role === "manager" || viewer.role === "hr_admin";

export type PersonContext = { relation: Relationship };
export type RequestView = { employeeId: string; status: string; startDate: string };
export type DecideContext = { employeeId: string; approverKind: "manager" | "hr"; approverId: string | null };
export type CalendarScope = "team" | "company";

export const policies = {
  viewDirectory: policy("viewDirectory", () => true),
  viewDeactivatedStaff: policy("viewDeactivatedStaff", isHr),

  /** One's own picture, or anyone's for HR. A manager does not change a report's. */
  changePicture: policy<{ personId: string }>("changePicture", (viewer, { personId }) => personId === viewer.userId || isHr(viewer)),

  viewLeave: policy<PersonContext>("viewLeave", (viewer, { relation }) => {
    if (isHr(viewer) || relation === "self") return true;
    return viewer.role === "manager" && relation === "direct_report";
  }),
  submitOwnLeave: policy("submitOwnLeave", () => true),
  recordLeaveFor: policy<PersonContext>("recordLeaveFor", (viewer, { relation }) => relation === "self" || isHr(viewer)),

  decide: policy<DecideContext>("decide", (viewer, request) => {
    if (request.employeeId === viewer.userId) return false;
    if (isHr(viewer)) return true;
    return viewer.role === "manager" && request.approverKind === "manager" && request.approverId === viewer.userId;
  }),
  withdraw: policy<RequestView>(
    "withdraw",
    (viewer, request) => request.employeeId === viewer.userId && request.status === "pending",
  ),
  /** `today` and `startDate` are ISO dates (YYYY-MM-DD) in the company timezone. */
  cancel: policy<{ request: RequestView; today: string }>("cancel", (viewer, { request, today }) => {
    if (request.status !== "approved") return false;
    if (isHr(viewer)) return true;
    return request.employeeId === viewer.userId && request.startDate > today;
  }),

  /** The approvals page: managers (their reports) and HR. */
  viewApprovals: policy("viewApprovals", isManagerOrHr),

  viewCalendar: policy<CalendarScope>("viewCalendar", (viewer, scope) => scope === "team" || isHr(viewer)),

  exportOwnHistory: policy("exportOwnHistory", () => true),
  exportTeamReport: policy("exportTeamReport", isManagerOrHr),
  exportCompanyReports: policy("exportCompanyReports", isHr),
  exportBusinessData: policy("exportBusinessData", isHr),
  /** One CSV report by name. An unknown name is never allowed, so it looks like a missing page. */
  downloadReport: policy<string>("downloadReport", (viewer, report) => {
    // The same rules as exportCompanyReports, exportTeamReport and exportOwnHistory.
    if (report === "requests" || report === "balances") return isHr(viewer);
    if (report === "team-requests") return isManagerOrHr(viewer);
    return report === "my-history";
  }),

  /** Every page under /admin; each page checks its own policy as well. */
  viewAdminArea: policy("viewAdminArea", isHr),
  manageStaff: policy("manageStaff", isHr),
  manageLeaveSettings: policy("manageLeaveSettings", isHr),
  viewAudit: policy("viewAudit", isHr),
  manageEmailDelivery: policy("manageEmailDelivery", isHr),
} as const;

export type PolicyName = keyof typeof policies;

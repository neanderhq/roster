// Shared by the server and the browser. No server-only imports.

export const LEAVE_KINDS = ["annual", "sick", "unpaid", "parental"] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];

export const KIND_LABELS: Record<LeaveKind, string> = { annual: "Annual leave", sick: "Sick leave", unpaid: "Unpaid leave", parental: "Parental leave" };

/** For a column headed "Kind". */
export const KIND_SHORT: Record<LeaveKind, string> = { annual: "Annual", sick: "Sick", unpaid: "Unpaid", parental: "Parental" };
export const kindChoices = LEAVE_KINDS.map((value) => ({ value, label: KIND_LABELS[value] }));

/**
 * Which kinds come out of the yearly allowance. The database has the same rule in `uses_allowance()`,
 * which every balance is computed with; a test keeps the two equal.
 */
const FROM_ALLOWANCE: Record<LeaveKind, boolean> = { annual: true, sick: false, unpaid: false, parental: false };
export const usesAllowance = (kind: LeaveKind): boolean => FROM_ALLOWANCE[kind];

export const isLeaveKind = (value: string): value is LeaveKind => (LEAVE_KINDS as readonly string[]).includes(value);

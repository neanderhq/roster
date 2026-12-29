/**
 * The company default can change from a certain year on. `defaultAnnualAllowance` is the newest
 * one; each entry here says what applied to the years before `before`.
 */
export type AllowanceHistory = Array<{ before: number; days: number }>;
export type DefaultAllowance = { defaultAnnualAllowance: number; allowanceHistory: AllowanceHistory };

/** The default for one leave year. The database has the same rule in `default_allowance()`. */
export function defaultFor(settings: DefaultAllowance, year: number): number {
  const earlier = settings.allowanceHistory.filter((entry) => year < entry.before).sort((a, b) => a.before - b.before)[0];
  return earlier?.days ?? settings.defaultAnnualAllowance;
}

/**
 * The allowance in the year someone starts: a twelfth for each month from the month of their first
 * day on, rounded up to a half day. Nothing before that year. The database has the same rule in
 * `part_year_allowance()`.
 */
export function partYear(days: number, year: number, startDate: string | null): number {
  const first = startDate ? Number(startDate.slice(0, 4)) : year - 1;
  if (first !== year) return first < year ? days : 0;
  return Math.ceil(((days * (13 - Number(startDate!.slice(5, 7)))) / 12) * 2) / 2;
}

/** The settings after the default becomes `days` from the year `from` on. Years before it keep theirs. */
export function changeDefault(settings: DefaultAllowance, days: number, from: number): DefaultAllowance {
  const before = defaultFor(settings, from - 1);
  const kept = settings.allowanceHistory.filter((entry) => entry.before < from);
  return {
    defaultAnnualAllowance: days,
    allowanceHistory: before === days && kept.length === 0 ? [] : [...kept, { before: from, days: before }],
  };
}

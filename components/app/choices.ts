export type Choice = { value: string; label: string; /** A quiet badge beside it. */ note?: string };

/** Records as choices, after the empty one. Kept out of the client files, so pages can call it on the server. */
export const choices = (empty: string, rows: ReadonlyArray<{ id: string; name: string }>): Choice[] => [
  { value: "", label: empty },
  ...rows.map((row) => ({ value: row.id, label: row.name })),
];

export const yearChoices = (years: readonly number[], current: number): Choice[] =>
  years.map((year) => ({ value: String(year), label: String(year), note: year === current ? "Current" : undefined }));

/** The statuses of a request, written as names. */
export const statusChoices = (statuses: readonly string[]): Choice[] => statuses.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));

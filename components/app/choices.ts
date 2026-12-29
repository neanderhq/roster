export type Choice = { value: string; label: string; /** Shown beside it in the open list only. */ note?: string };

/** Records as choices, after the empty one. Kept out of the client files, so pages can call it on the server. */
export const choices = (empty: string, rows: ReadonlyArray<{ id: string; name: string }>): Choice[] => [
  { value: "", label: empty },
  ...rows.map((row) => ({ value: row.id, label: row.name })),
];

export const yearChoices = (years: readonly number[], current: number): Choice[] =>
  years.map((year) => ({ value: String(year), label: String(year), note: year === current ? "This year" : undefined }));

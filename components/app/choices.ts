export type Choice = { value: string; label: string };

/** Records as choices, after the empty one. Kept out of the client files, so pages can call it on the server. */
export const choices = (empty: string, rows: ReadonlyArray<{ id: string; name: string }>): Choice[] => [
  { value: "", label: empty },
  ...rows.map((row) => ({ value: row.id, label: row.name })),
];

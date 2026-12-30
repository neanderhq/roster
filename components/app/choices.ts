export type Choice = {
  value: string;
  label: string;
  /** A quiet badge beside it. */
  note?: string;
  /** Someone: shown with their picture and found by their email too. */
  person?: { email?: string; detail?: string | null };
};
export type NamedRow = { id: string; name: string; email?: string; detail?: string | null };

/** Records as choices, after the empty one. Kept out of the client files, so pages can call it on the server. */
export const choices = (empty: string, rows: readonly NamedRow[]): Choice[] => [
  { value: "", label: empty },
  ...rows.map((row) => ({ value: row.id, label: row.name, person: row.email === undefined ? undefined : { email: row.email, detail: row.detail } })),
];

export const yearChoices = (years: readonly number[], current: number): Choice[] =>
  years.map((year) => ({ value: String(year), label: String(year), note: year === current ? "Current" : undefined }));

/** The statuses of a request, written as names. */
export const statusChoices = (statuses: readonly string[]): Choice[] => statuses.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));

/** A list this long opens with a search. */
const LONG = 10;
export const searchable = (options: readonly Choice[]) => options.length > LONG || options.some((option) => option.person);

const LETTERS: Record<string, string> = { ß: "ss", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", æ: "ae", œ: "oe", ı: "i" };
/** Lower case without accents, so "jose" finds "José" and "soren" finds "Søren". */
export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[ßøłđðþæœı]/g, (letter) => LETTERS[letter]!);

/** The choices with every word of the search in their name or email. */
export function findChoices(options: readonly Choice[], term: string): Choice[] {
  const words = plain(term).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  return options.filter((option) => {
    const text = plain(`${option.label} ${option.person?.email ?? ""}`);
    return words.every((word) => text.includes(word));
  });
}

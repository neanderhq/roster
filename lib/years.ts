/** The year a page shows. Next year is the last one; anything else in the address falls back to the current year. */
export function pickYear(requested: string | undefined, current: number): number {
  const year = Number(requested);
  return requested && Number.isInteger(year) && year >= 2000 && year <= current + 1 ? year : current;
}

/** Leave years to choose from: next year back to the first one with data, newest first. `shown` is always among them. */
export function leaveYearsFrom(first: number | null, current: number, shown = current): number[] {
  const oldest = Math.min(first ?? current, current);
  const years = Array.from({ length: current + 2 - oldest }, (_, index) => current + 1 - index);
  return years.includes(shown) || shown > current ? years : [...years, shown].sort((a, b) => b - a);
}

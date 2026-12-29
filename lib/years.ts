/** Leave years to choose from: next year back to the first one with data, newest first. `shown` is always among them. */
export function leaveYearsFrom(first: number | null, current: number, shown = current): number[] {
  const oldest = Math.min(first ?? current, current);
  const years = Array.from({ length: current + 2 - oldest }, (_, index) => current + 1 - index);
  return years.includes(shown) ? years : [...years, shown].sort((a, b) => b - a);
}

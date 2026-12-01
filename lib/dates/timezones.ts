/** IANA time zone names the runtime knows, plus UTC (some runtimes leave it out of the list). */
export function supportedTimezones(): string[] {
  const names = new Set(Intl.supportedValuesOf("timeZone"));
  names.add("UTC");
  return [...names].sort();
}

export function isSupportedTimezone(value: string): boolean {
  return supportedTimezones().includes(value);
}

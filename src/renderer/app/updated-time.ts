const units: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60],
];

/** Largest whole unit elapsed since an instant; under a minute, and instants ahead of the clock, count as zero seconds. */
export function elapsedUnit(at: number, now: number): { value: number; unit: Intl.RelativeTimeFormatUnit } {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  for (const [unit, size] of units) if (seconds >= size) return { value: Math.floor(seconds / size), unit };
  return { value: 0, unit: "second" };
}

/** Compact past-relative label such as "now", "5m ago", or "5分钟前". */
export function formatUpdatedTime(locale: string, at: number, now: number): string {
  const { value, unit } = elapsedUnit(at, now);
  const format = new Intl.RelativeTimeFormat(locale, { style: "narrow", numeric: value === 0 ? "auto" : "always" });
  return format.format(-value, unit);
}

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

/** Exact timestamp for session preview headers: time only today, month/day + time this year, full date in earlier years. */
export function formatPreviewTime(locale: string, at: number, now: number): string {
  const target = new Date(at), current = new Date(now);
  const sameYear = target.getFullYear() === current.getFullYear();
  const sameDay = sameYear && target.getMonth() === current.getMonth() && target.getDate() === current.getDate();
  if (sameDay) return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(target);
  if (sameYear) return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(target);
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(target);
}

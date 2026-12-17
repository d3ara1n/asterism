const relativeUnits: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

function relativeFormatter(locale: string): Intl.RelativeTimeFormat {
  let formatter = relativeFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    relativeFormatters.set(locale, formatter);
  }
  return formatter;
}

/** Largest whole unit elapsed since an instant; under a minute, and instants ahead of the clock, return null. */
export function elapsedMessageUnit(at: number, now: number): { value: number; unit: Intl.RelativeTimeFormatUnit } | null {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  for (const [unit, size] of relativeUnits) if (seconds >= size) return { value: Math.floor(seconds / size), unit };
  return null;
}

/** Short past-relative message timestamp, using the provided label for instants under a minute. */
export function formatRelativeMessageTime(locale: string, at: number, now: number, justNow: string): string {
  const elapsed = elapsedMessageUnit(at, now);
  return elapsed ? relativeFormatter(locale).format(-elapsed.value, elapsed.unit) : justNow;
}

/** Calendar comparisons use the same local timezone as the displayed timestamp, including year boundaries. */
export function messageTimeOptions(date: Date, now: Date): Intl.DateTimeFormatOptions {
  const options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
  const sameYear = date.getFullYear() === now.getFullYear();
  const today = sameYear && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (!today) { options.month = "short"; options.day = "numeric"; }
  if (!sameYear) options.year = "numeric";
  return options;
}

import type { AlarmData, AlarmSettings, TimerData, TimerSettings } from "./contract.ts";

/** Distinct weekdays in Sunday-first order. */
export function normalizeWeekdays(weekdays: readonly number[]): number[] {
  return [...new Set(weekdays)].sort((a, b) => a - b);
}

/**
 * The first selected weekday occurrence strictly after now. Local calendar arithmetic preserves the chosen
 * clock time across daylight-saving changes; a skipped local hour resolves through Date normalization.
 */
export function nextAlarmAt(settings: Pick<AlarmSettings, "time" | "weekdays">, now: number): number {
  const [hours, minutes] = settings.time.split(":").map(Number) as [number, number];
  const candidate = new Date(now);
  for (let day = 0; day <= 7; day++) {
    candidate.setHours(hours, minutes, 0, 0);
    if (candidate.getTime() > now && settings.weekdays.includes(candidate.getDay())) return candidate.getTime();
    candidate.setDate(candidate.getDate() + 1);
  }
  throw new Error("The alarm has no selected weekday.");
}

/** An overdue countdown fires once; a repeating countdown begins again at its actual trigger time. */
export function expireTimer(state: TimerData, now: number): TimerData | null {
  if (state.nextAt === null || state.nextAt > now) return null;
  return { ...state, nextAt: state.repeat ? now + state.durationSeconds * 1000 : null,
    remainingMs: state.repeat ? state.durationSeconds * 1000 : 0 };
}

/** An overdue alarm fires once, then waits for its next future occurrence. */
export function expireAlarm(state: AlarmData, now: number): AlarmData | null {
  if (!state.enabled || state.nextAt === null || state.nextAt > now) return null;
  return { ...state, nextAt: nextAlarmAt(state, now) };
}

export function controlTimer(state: TimerData, action: "start" | "pause" | "reset", now: number): TimerData {
  if (action === "reset") return { ...state, nextAt: null, remainingMs: state.durationSeconds * 1000 };
  if (action === "pause") return state.nextAt === null ? state
    : { ...state, nextAt: null, remainingMs: Math.max(0, state.nextAt - now) };
  return state.nextAt !== null ? state
    : { ...state, nextAt: now + (state.remainingMs || state.durationSeconds * 1000) };
}

/** A configured timer is stopped at its full duration. */
export function configureTimer(settings: TimerSettings): TimerData {
  return { ...settings, nextAt: null, remainingMs: settings.durationSeconds * 1000 };
}

export function setAlarmEnabled(state: AlarmData, enabled: boolean, now: number): AlarmData {
  return { ...state, enabled, nextAt: enabled ? nextAlarmAt(state, now) : null };
}

export type TimerPhase = "running" | "paused" | "finished" | "stopped";
export function timerPhase(data: TimerData): TimerPhase {
  return data.nextAt !== null ? "running"
    : data.remainingMs === 0 ? "finished" : data.remainingMs < data.durationSeconds * 1000 ? "paused" : "stopped";
}

/** Countdown left as observed at one moment; a running deadline is measured from that moment, never from the current clock. */
export function remainingAt(data: TimerData, at: number): number {
  return data.nextAt === null ? data.remainingMs : Math.max(0, data.nextAt - at);
}

/** Share of the full duration left at one moment; a finished countdown reads as complete rather than empty. */
export function remainingFraction(data: TimerData, at: number): number {
  if (timerPhase(data) === "finished") return 1;
  return Math.min(1, remainingAt(data, at) / (data.durationSeconds * 1000));
}

/** Named weekday sets; other selections are listed day by day. */
export function weekdayPattern(weekdays: readonly number[]): "daily" | "weekdays" | "weekends" | null {
  const days = normalizeWeekdays(weekdays).join();
  return days === "0,1,2,3,4,5,6" ? "daily" : days === "1,2,3,4,5" ? "weekdays" : days === "0,6" ? "weekends" : null;
}

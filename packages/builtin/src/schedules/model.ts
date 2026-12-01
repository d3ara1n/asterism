import type { AlarmData, TimerData } from "./contract.ts";
import { timerPhase } from "./time.ts";

/** Model receipts report the resulting schedule in local clock terms; tool inputs are not repeated. */
const pad = (value: number) => String(value).padStart(2, "0");
const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const mondayFirst = [1, 2, 3, 4, 5, 6, 0] as const;

/** ISO 8601 local time with the computer's UTC offset, so the model reads both the clock time and the instant. */
export function localIso(at: number): string {
  const date = new Date(at), offset = -date.getTimezoneOffset(), abs = Math.abs(offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    + `${offset < 0 ? "-" : "+"}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** Whole seconds, rounded up as the countdown displays them. */
export function spanText(ms: number): string {
  const total = Math.ceil(ms / 1000), hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60, seconds = total % 60;
  const parts = [hours && `${hours}h`, minutes && `${minutes}m`, seconds && `${seconds}s`].filter(Boolean);
  return parts.length ? parts.join("") : "0s";
}

function weekdaysText(weekdays: readonly number[]): string {
  const days = mondayFirst.filter(day => weekdays.includes(day));
  if (days.length === 7) return "every day";
  if (days.join() === "1,2,3,4,5") return "Monday–Friday";
  return days.map(day => dayNames[day]).join(", ");
}

const messageText = (message: string) => message.trim() ? `Message: ${message}` : "No message set.";

export function timerStatusToModel(data: TimerData): string {
  switch (timerPhase(data)) {
    case "running": return `Running; expires at ${localIso(data.nextAt!)}.`;
    case "paused": return `Paused; ${spanText(data.remainingMs)} left.`;
    case "finished": return "Finished.";
    case "stopped": return `Stopped; ${spanText(data.remainingMs)} left.`;
  }
}
export function timerToModel(data: TimerData): string {
  return `${timerStatusToModel(data)} Duration ${spanText(data.durationSeconds * 1000)}${data.repeat ? ", repeating" : ""}. ${messageText(data.message)}`;
}

export function alarmStatusToModel(data: AlarmData): string {
  return data.enabled && data.nextAt !== null
    ? `Enabled; next at ${localIso(data.nextAt)} (${dayNames[new Date(data.nextAt).getDay()]}).` : "Disabled.";
}
export function alarmToModel(data: AlarmData): string {
  return `${alarmStatusToModel(data)} ${data.time} on ${weekdaysText(data.weekdays)}. ${messageText(data.message)}`;
}

export const configuredTimerToModel = () => "Configured; stopped at full duration.";
export const configuredAlarmToModel = () => "Configured; disabled.";

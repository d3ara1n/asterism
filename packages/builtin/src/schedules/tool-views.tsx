import type { ReactNode } from "react";
import { Repeat } from "lucide-react";
import type { Json, UiText } from "@asterism-app/sdk/contracts";
import { useI18n, type ToolRenderProps, type ToolRendererDefinition } from "@asterism-app/sdk/renderer";
import { ToolHeader, ToolScrollArea, useToolResourceSubject, cn } from "@asterism-app/sdk/ui";
import { scheduleMessages as messages } from "../messages/schedules";
import { inputField, inputText } from "../shared/tool-preview";
import type { AlarmData, TimerData } from "./contract";
import { formatDuration, weekOrder, weekdayDate } from "./shared";
import { remainingAt, remainingFraction, timerPhase, weekdayPattern, type TimerPhase } from "./time";
import shared from "../shared/shared.module.css";
import styles from "./schedules.module.css";

/*
 * Settled results are snapshots of the schedule when the call finished. Times derive from the recorded finish time,
 * never the current clock, and nothing here is interactive or updates while the call stays in history.
 */

type TimerProps = ToolRenderProps<TimerData, Json, Json>;
type AlarmProps = ToolRenderProps<AlarmData, Json, Json>;

const snapshotAt = ({ invocation }: { invocation: TimerProps["invocation"] }) => invocation.finishedAt ?? invocation.startedAt ?? null;
const barTone: Record<TimerPhase, string> = {
  running: styles.barRunning, paused: styles.barPaused, finished: styles.barFinished, stopped: styles.barStopped,
};

function clock(i18n: ReturnType<typeof useI18n>, at: number, withWeekday: boolean): string {
  return i18n.formatDate(at, { ...(withWeekday ? { weekday: "short" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

function MessageQuote({ message }: { message: string }) {
  const i18n = useI18n();
  if (!message.trim()) return <p className={cn("type-caption", shared.warning)}>{i18n.text(messages.noMessage)}</p>;
  return <ToolScrollArea className={styles.quoteScroll}>
    <p className={cn("type-body", styles.quoteText)}>{message}</p>
  </ToolScrollArea>;
}

/* ---------- timer ---------- */

function timerHeader(label: UiText) {
  return function TimerHeader(props: TimerProps) {
    const i18n = useI18n(), data = props.result?.data, at = snapshotAt(props);
    const subject = useToolResourceSubject(props.invocation.resource);
    let summary: ReactNode, meta: ReactNode;
    if (data) {
      const phase = timerPhase(data);
      const left = data.nextAt === null || at !== null ? remainingAt(data, at ?? 0) : null;
      summary = left !== null && <span className={shared.tabular}>{formatDuration(Math.ceil(left / 1000), data.durationSeconds >= 3600)}</span>;
      meta = phase === "running"
        ? i18n.formatMessage(messages.expiresAt, { time: clock(i18n, data.nextAt!, at !== null && !sameDay(at, data.nextAt!)) })
        : i18n.text(messages[phase]);
    } else {
      // A rejected configuration has no resulting state; its submitted duration still names the attempt.
      const seconds = inputField(props.args, "durationSeconds");
      summary = typeof seconds === "number" && <span className={shared.tabular}>{formatDuration(seconds, seconds >= 3600)}</span>;
    }
    return <ToolHeader label={i18n.text(label)} subject={subject} summary={summary} meta={meta} />;
  };
}

function TimerBody(props: TimerProps) {
  const i18n = useI18n(), data = props.result?.data, at = snapshotAt(props);
  if (!data) return null;
  const phase = timerPhase(data);
  // Without a recorded time, a running countdown's share at the snapshot is unknown, so the bar is left out.
  const fraction = data.nextAt === null || at !== null ? remainingFraction(data, at ?? 0) : null;
  const total = formatDuration(data.durationSeconds, data.durationSeconds >= 3600);
  return <div className={shared.toolStack}>
    {fraction !== null && <div role="img" aria-label={i18n.text(messages[phase])} className={styles.progressTrack}>
      <div className={cn(styles.progressBar, barTone[phase])} style={{ width: `${fraction * 100}%` }} />
    </div>}
    <p className={cn("type-caption", styles.timerMeta)}>
      {i18n.formatMessage(messages.totalDuration, { duration: total })}
      {data.repeat && <><span aria-hidden>·</span><Repeat size={12} aria-hidden />{i18n.text(messages.repeat)}</>}
    </p>
    <MessageQuote message={data.message} />
  </div>;
}

function timerViews(label: UiText) {
  return { result: { headerRenderer: timerHeader(label), bodyRenderer: TimerBody } } satisfies ToolRendererDefinition<TimerData, Json, Json>;
}

/* ---------- alarm ---------- */

function useWeekdaysText(weekdays: readonly number[]): string {
  const i18n = useI18n(), pattern = weekdayPattern(weekdays);
  if (pattern === "daily") return i18n.text(messages.daily);
  if (pattern === "weekdays") return i18n.text(messages.workdays);
  if (pattern === "weekends") return i18n.text(messages.weekends);
  return weekOrder.filter(day => weekdays.includes(day)).map(day => i18n.formatDate(weekdayDate(day), { weekday: "short" })).join(" ");
}

function AlarmSummary({ time, weekdays }: { time: string; weekdays: readonly number[] }) {
  return <span className={shared.tabular}>{time} · {useWeekdaysText(weekdays)}</span>;
}

function alarmHeader(label: UiText) {
  return function AlarmHeader(props: AlarmProps) {
    const i18n = useI18n(), data = props.result?.data;
    const subject = useToolResourceSubject(props.invocation.resource);
    // A rejected configuration keeps its submitted schedule as the summary.
    const time = data?.time ?? inputText(props.args, "time");
    const days = data?.weekdays ?? inputField(props.args, "weekdays");
    const weekdays = Array.isArray(days) ? days.filter((day): day is number => typeof day === "number") : [];
    const meta = data && (data.enabled && data.nextAt !== null ? clock(i18n, data.nextAt, true) : i18n.text(messages.off));
    return <ToolHeader label={i18n.text(label)} subject={subject}
      summary={time !== undefined && weekdays.length > 0 && <AlarmSummary time={time} weekdays={weekdays} />} meta={meta} />;
  };
}

/** A calendar-header row: selected days read in the foreground, and a dot marks the day of the next occurrence. */
function AlarmBody({ result }: AlarmProps) {
  const i18n = useI18n(), data = result?.data;
  if (!data) return null;
  const nextDay = data.enabled && data.nextAt !== null ? new Date(data.nextAt).getDay() : null;
  return <div className={shared.toolStack}>
    <ol className={styles.weekdayRow} aria-label={i18n.text(messages.weekdays)}>
      {weekOrder.map(day => {
        const selected = data.weekdays.includes(day), next = day === nextDay;
        const name = i18n.formatDate(weekdayDate(day), { weekday: "long" });
        return <li key={day} aria-label={next ? `${name}, ${i18n.text(messages.nextOccurrence)}` : name}
          aria-current={next ? "date" : undefined}
          className={cn("type-caption", styles.weekdayCell, selected ? shared.foreground : styles.weekdayCellInactive)}>
          <span aria-hidden>{i18n.formatDate(weekdayDate(day), { weekday: "short" })}</span>
          <span aria-hidden className={cn(styles.weekdayDot, next && styles.weekdayDotNext)} />
        </li>;
      })}
    </ol>
    <MessageQuote message={data.message} />
  </div>;
}

function alarmViews(label: UiText) {
  return { result: { headerRenderer: alarmHeader(label), bodyRenderer: AlarmBody } } satisfies ToolRendererDefinition<AlarmData, Json, Json>;
}

export const timerGetViews = timerViews(messages.timerGet);
export const timerSetViews = timerViews(messages.timerSet);
export const timerStartViews = timerViews(messages.timerStart);
export const timerPauseViews = timerViews(messages.timerPause);
export const timerResetViews = timerViews(messages.timerReset);
export const alarmGetViews = alarmViews(messages.alarmGet);
export const alarmSetViews = alarmViews(messages.alarmSet);
export const alarmEnableViews = alarmViews(messages.alarmEnable);
export const alarmDisableViews = alarmViews(messages.alarmDisable);

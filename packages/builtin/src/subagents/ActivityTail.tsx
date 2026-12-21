import { TooltipHint, cn, StatusIcon, type StatusTone } from "@asterism-app/sdk/ui";
import type { ReactNode } from "react";
import { Brain, Clock, MessageSquarePlus, Minimize2, TextQuote, Wrench, type LucideIcon } from "lucide-react";
import { useI18n, useRendererTools } from "@asterism-app/sdk/renderer";
import { subagentMessages as messages } from "../messages/subagents";
import type { ActivityEntry } from "./contract";
import shared from "../shared/shared.module.css";
import styles from "./subagents.module.css";

const toolTones: Record<Extract<ActivityEntry, { kind: "tool" }>["state"], StatusTone> = {
  running: "progress", succeeded: "success", partial: "warning", rejected: "error", failed: "error", cancelled: "neutral", unknown: "neutral",
};
const maintenanceTones: Record<Extract<ActivityEntry, { kind: "pruning" | "compaction" }>["state"], StatusTone> = {
  running: "progress", done: "neutral", failed: "error", cancelled: "neutral",
};

function Row({ tone, icon, children }: { tone: StatusTone; icon?: LucideIcon; children: ReactNode }) {
  return <li className={shared.row}><StatusIcon tone={tone} icon={icon} className={shared.iconSm} />{children}</li>;
}
/** Quoted italic text on one line: the icon tells model output from instructions; the closing quote survives truncation. */
function Quoted({ label, text, title, muted }: { label: string; text: string; title?: string; muted?: boolean }) {
  return <TooltipHint content={title ?? text}><span className={cn(styles.quotedText, muted && shared.muted)}>
    <span className={shared.srOnly}>{label}: </span>
    <span aria-hidden="true">“</span><span className={shared.truncate}>{text}</span><span aria-hidden="true">”</span>
  </span></TooltipHint>;
}

export type SteerState = "delivered" | "pending" | "undelivered";
/** Instructions sent to the task; queued or late instructions carry their delivery state. */
export function SteerRow({ text, state = "delivered" }: { text: string; state?: SteerState }) {
  const i18n = useI18n();
  return <Row tone={state === "undelivered" ? "warning" : "neutral"} icon={state === "pending" ? Clock : MessageSquarePlus}>
    <Quoted label={i18n.text(messages.steering)} text={text} muted={state === "pending"} />
    {state !== "delivered" && <span className={shared.shrinkMuted}>{i18n.text(state === "pending" ? messages.pending : messages.undelivered)}</span>}
  </Row>;
}

/** One row per step: status icon, then the tool's localized name and subject, or the quoted text. */
export function ActivityRow({ entry }: { entry: ActivityEntry }) {
  const i18n = useI18n(), tools = useRendererTools();
  switch (entry.kind) {
    case "steer": return <SteerRow text={entry.text} />;
    case "pruning":
    case "compaction": return <Row tone={maintenanceTones[entry.state]} icon={entry.state === "running" ? undefined : Minimize2}>
      <span className={entry.state === "done" || entry.state === "cancelled" ? shared.muted : undefined}>
        {i18n.formatMessage(messages[entry.kind], { state: entry.state })}
      </span>
    </Row>;
    case "text": return <Row tone="neutral" icon={TextQuote}><Quoted label={i18n.text(messages.output)} text={entry.preview} muted /></Row>;
    case "thinking": return <Row tone={entry.state === "running" ? "progress" : "neutral"} icon={Brain}><span>{i18n.text(messages.thinking)}</span></Row>;
    case "tool": {
      const label = tools.label(entry.name, entry.implementation);
      return <Row tone={toolTones[entry.state]} icon={entry.state === "running" ? undefined : Wrench}>
        {label ? <TooltipHint content={entry.name}><span className={shared.shrink}>{label}</span></TooltipHint> : <span className={cn(shared.shrink, shared.mono)}>{entry.name}</span>}
        {entry.subject && <TooltipHint content={entry.subject}><span className={styles.toolSubject}>{entry.subject}</span></TooltipHint>}
        <span className={shared.srOnly}>{i18n.formatMessage(messages.toolState, { state: entry.state })}</span>
      </Row>;
    }
  }
}

/** Process steps in order, followed by instructions still waiting in the task's input queue. */
export function ActivityList({ entries, queued = [], hidden = 0 }: { entries: readonly ActivityEntry[]; queued?: readonly string[]; hidden?: number }) {
  const i18n = useI18n();
  return <div className={styles.activityContainer}>
    {hidden > 0 && <p className="type-caption">{i18n.formatMessage(messages.earlierSteps, { count: hidden })}</p>}
    <ul className={shared.stackXs}>
      {entries.map((entry, index) => <ActivityRow key={hidden + index} entry={entry} />)}
      {queued.map((text, index) => <SteerRow key={`queued:${index}`} text={text} state="pending" />)}
    </ul>
  </div>;
}
/** Recent steps supplied by the pool, with the count of omitted earlier steps. */
export function ActivityTail({ entries, total }: { entries: readonly ActivityEntry[]; total: number }) {
  return total ? <ActivityList entries={entries} hidden={total - entries.length} /> : null;
}
/** Instructions that reached the task and those that arrived too late, for a finished task. */
export function InstructionList({ activity, undelivered }: { activity: readonly ActivityEntry[]; undelivered: readonly string[] }) {
  const delivered = activity.flatMap(entry => entry.kind === "steer" ? [entry.text] : []);
  if (!delivered.length && !undelivered.length) return null;
  return <ul className={styles.instructionList}>
    {delivered.map((text, index) => <SteerRow key={`d:${index}`} text={text} />)}
    {undelivered.map((text, index) => <SteerRow key={`u:${index}`} text={text} state="undelivered" />)}
  </ul>;
}

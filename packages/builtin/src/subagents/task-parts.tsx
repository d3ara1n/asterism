import { TooltipHint, StatusBadge, StatusIcon, cn, type StatusTone } from "@asterism-app/sdk/ui";
import { useEffect, useState } from "react";
import { CircleDashed, CircleDot, CircleSlash, type LucideIcon } from "lucide-react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { subagentMessages as messages } from "../messages/subagents";
import type { TaskSnapshot, TaskSummary } from "./contract";
import shared from "../shared/shared.module.css";
import styles from "./subagents.module.css";

export function stateOf(status: TaskSnapshot["status"]) { return status.phase === "finished" ? status.outcome : status.phase; }
export const stateTones: Record<ReturnType<typeof stateOf>, StatusTone> = {
  queued: "neutral", running: "progress", succeeded: "success", partial: "warning", failed: "error", cancelled: "neutral",
};
export function TaskStatus({ status, still = false }: { status: TaskSnapshot["status"]; still?: boolean }) {
  const state = stateOf(status);
  return <StatusBadge tone={stateTones[state]} still={still}>{useI18n().formatMessage(messages.state, { state })}</StatusBadge>;
}
/** Static shapes for states whose tone default does not tell them apart; the remaining states use their tone's icon. */
const stateIcons: Partial<Record<ReturnType<typeof stateOf>, LucideIcon>> = { queued: CircleDashed, running: CircleDot, cancelled: CircleSlash };
/** Status at one moment, such as a snapshot read: a still icon and plain text, so it does not read as live. */
export function TaskStateText({ status }: { status: TaskSnapshot["status"] }) {
  const state = stateOf(status);
  return <span className={cn("type-caption", styles.stateText)}>
    <StatusIcon tone={stateTones[state]} icon={stateIcons[state]} still className={styles.statusIconXs} />
    {useI18n().formatMessage(messages.state, { state })}
  </span>;
}
/** The same still status as an icon alone, for one column of a task list; the state name is the tooltip and accessible text. */
export function TaskStateIcon({ status }: { status: TaskSnapshot["status"] }) {
  const state = stateOf(status), label = useI18n().formatMessage(messages.state, { state });
  return <TooltipHint content={label}><span className={styles.stateIconWrap}>
    <StatusIcon tone={stateTones[state]} icon={stateIcons[state]} still className={shared.iconSm} />
    <span className={shared.srOnly}>{label}</span>
  </span></TooltipHint>;
}

/** Elapsed time keeps counting between published updates while the task runs. */
function useLiveElapsed(elapsedMs: number, live: boolean): number {
  const [received, setReceived] = useState(() => ({ elapsedMs, at: Date.now() }));
  const [now, setNow] = useState(Date.now);
  if (received.elapsedMs !== elapsedMs) setReceived({ elapsedMs, at: Date.now() });
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  return live ? received.elapsedMs + Math.max(0, now - received.at) : elapsedMs;
}
/** Model, request count, and elapsed time, followed by optional further facts. */
export function Usage({ usage, live, extra = [] }: { usage: TaskSummary["usage"]; live: boolean; extra?: string[] }) {
  const i18n = useI18n();
  const elapsedMs = useLiveElapsed(usage.elapsedMs, live);
  const parts = [usage.model, i18n.formatMessage(messages.usage, { requests: usage.requests, seconds: Math.round(elapsedMs / 1000) }), ...extra];
  return <p className="type-caption">{parts.filter(Boolean).join(" · ")}</p>;
}

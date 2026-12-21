import type { AgentActivity, MaintenanceOperation } from "../feedback";

/** Working and measurements share one row. Maintenance and retries are
 * independent work that can remain visible alongside a completed reply. */
export function executionRow({ running, activeTail, hasFooter, activity, operation }: {
  running: boolean; activeTail: boolean; hasFooter: boolean;
  activity: AgentActivity | null; operation: MaintenanceOperation | undefined;
}) {
  if (!activeTail) return null;
  if (running && (operation || activity)) return "status";
  if (hasFooter) return null;
  return running ? "status" : "reserved";
}

/** The execution phase shown at the end of the conversation. Maintenance takes precedence because a retry cannot run during it. */
export type ExecutionPhase =
  | { kind: "working" }
  | { kind: "pruning" }
  | { kind: "compressing" }
  | { kind: "retrying"; attempt: number; max: number }
  | { kind: "waiting"; attempt: number; max: number; seconds: number };

export function executionPhase(activity: AgentActivity | null, maintenance: MaintenanceOperation | undefined, now: number): ExecutionPhase {
  if (maintenance === "pruning") return { kind: "pruning" };
  if (maintenance === "compression") return { kind: "compressing" };
  if (!activity) return { kind: "working" };
  const { attempt, max, resumeAt } = activity;
  if (resumeAt === null) return { kind: "retrying", attempt, max };
  return { kind: "waiting", attempt, max, seconds: Math.ceil(Math.max(0, resumeAt - now) / 1000) };
}

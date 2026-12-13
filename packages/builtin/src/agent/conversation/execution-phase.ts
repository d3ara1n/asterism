import type { AgentActivity, MaintenanceOperation } from "../feedback";

/** The execution phase shown at the end of the conversation. Maintenance takes precedence because a retry cannot run during it. */
export type ExecutionPhase =
  | { kind: "working" }
  | { kind: "shaking" }
  | { kind: "compressing" }
  | { kind: "retrying"; attempt: number; max: number }
  | { kind: "waiting"; attempt: number; max: number; seconds: number };

export function executionPhase(activity: AgentActivity | null, maintenance: MaintenanceOperation | undefined, now: number): ExecutionPhase {
  if (maintenance === "shake") return { kind: "shaking" };
  if (maintenance === "compression") return { kind: "compressing" };
  if (!activity) return { kind: "working" };
  const { attempt, max, resumeAt } = activity;
  if (resumeAt === null) return { kind: "retrying", attempt, max };
  return { kind: "waiting", attempt, max, seconds: Math.ceil(Math.max(0, resumeAt - now) / 1000) };
}

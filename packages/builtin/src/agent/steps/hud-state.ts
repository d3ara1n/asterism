import type { StatusTone } from "@asterism-app/sdk/ui";
import { countSteps, type AgentStep, type StepCounts } from "./contract.ts";

export type StepsHudHeaderKind =
  | "in_progress"
  | "pending"
  | "completed"
  | "partial_failure"
  | "failed"
  | "skipped";

export interface StepsHudState {
  readonly counts: StepCounts;
  readonly header: StepsHudHeaderKind;
  readonly headerTone: StatusTone;
}

/** The header follows live work until every step has settled; each progress segment shows its own status. */
export function summarizeStepsHud(steps: readonly AgentStep[]): StepsHudState {
  const counts = countSteps(steps);
  if (counts.inProgress > 0) return { counts, header: "in_progress", headerTone: "progress" };
  if (counts.pending > 0) return { counts, header: "pending", headerTone: "neutral" };
  if (counts.failed > 0) {
    return counts.done > 0
      ? { counts, header: "partial_failure", headerTone: "warning" }
      : { counts, header: "failed", headerTone: "error" };
  }
  if (counts.done > 0) return { counts, header: "completed", headerTone: "success" };
  return { counts, header: "skipped", headerTone: "neutral" };
}

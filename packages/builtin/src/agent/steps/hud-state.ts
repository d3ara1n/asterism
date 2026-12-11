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
  /** Completion share in [0, 1], derived from ended / total. */
  readonly progress: number;
  /** Overall summary state for the collapsed header and leading icon. */
  readonly header: StepsHudHeaderKind;
  /** Semantic tone for the header status icon and outcome label. */
  readonly headerTone: StatusTone;
  /** Semantic tone for the progress bar fill. */
  readonly progressTone: StatusTone;
  /** True once every step has reached a terminal state (done, skipped, or failed). */
  readonly allEnded: boolean;
}

/**
 * Derive header icon, outcome tone, and progress bar state from the ordered step list.
 * Mid-run failures shift the bar to warning early; terminal lists distinguish clean completion
 * (including done + skipped without failures), partial failure (failed with done), full failure
 * (failed with no done), and all-skipped.
 */
export function summarizeStepsHud(steps: readonly AgentStep[]): StepsHudState {
  const counts = countSteps(steps);
  const progress = counts.total > 0 ? counts.ended / counts.total : 0;

  if (counts.inProgress > 0) {
    return {
      counts,
      progress,
      header: "in_progress",
      headerTone: "progress",
      progressTone: counts.failed > 0 ? "warning" : "progress",
      allEnded: false,
    };
  }

  if (counts.pending > 0) {
    return {
      counts,
      progress,
      header: "pending",
      headerTone: "neutral",
      progressTone: counts.failed > 0 ? "warning" : "progress",
      allEnded: false,
    };
  }

  if (counts.failed > 0) {
    if (counts.done > 0) {
      return {
        counts,
        progress,
        header: "partial_failure",
        headerTone: "warning",
        progressTone: "warning",
        allEnded: true,
      };
    }
    return {
      counts,
      progress,
      header: "failed",
      headerTone: "error",
      progressTone: "error",
      allEnded: true,
    };
  }

  if (counts.done > 0) {
    return {
      counts,
      progress,
      header: "completed",
      headerTone: "success",
      progressTone: "success",
      allEnded: true,
    };
  }

  return {
    counts,
    progress,
    header: "skipped",
    headerTone: "neutral",
    progressTone: "neutral",
    allEnded: true,
  };
}

import { z } from "zod";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const stepStatusSchema = z.enum(["pending", "in_progress", "done", "skipped", "failed"]);
export type StepStatus = z.infer<typeof stepStatusSchema>;

export const stepSchema = z.strictObject({
  title: z.string().trim().min(1).describe("Short imperative title for the step."),
  status: stepStatusSchema.describe("Current step status."),
});
export type AgentStep = z.infer<typeof stepSchema>;

export const updateStepsArgs = z.strictObject({
  steps: z.array(stepSchema).describe("Complete ordered list of steps replacing the current list. Pass an empty array to clear."),
}).describe("Atomically replace the current ordered list of steps.");

export const UpdateStepsResult = builtin.data("agent.steps", z.strictObject({
  steps: z.array(stepSchema),
}).describe("Normalized snapshot of the current ordered steps."));
export type UpdateStepsData = z.infer<typeof UpdateStepsResult.schema>;

export const isTerminalStepStatus = (status: StepStatus): boolean =>
  status === "done" || status === "skipped" || status === "failed";

export interface StepCounts {
  total: number;
  pending: number;
  inProgress: number;
  done: number;
  skipped: number;
  failed: number;
  ended: number;
}

export function countSteps(steps: readonly AgentStep[]): StepCounts {
  let pending = 0, inProgress = 0, done = 0, skipped = 0, failed = 0;
  for (const step of steps) {
    if (step.status === "pending") pending++;
    else if (step.status === "in_progress") inProgress++;
    else if (step.status === "done") done++;
    else if (step.status === "skipped") skipped++;
    else failed++;
  }
  return { total: steps.length, pending, inProgress, done, skipped, failed, ended: done + skipped + failed };
}

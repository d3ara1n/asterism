import { defineTopLevelTool } from "@asterism-app/sdk/runtime";
import { UpdateStepsResult, countSteps, updateStepsArgs, type UpdateStepsData } from "./contract.ts";

function formatModelConfirmation(data: UpdateStepsData): string {
  if (data.steps.length === 0) return "Steps cleared.";
  const counts = countSteps(data.steps);
  const parts: string[] = [];
  if (counts.done) parts.push(`${counts.done} done`);
  if (counts.inProgress) parts.push(`${counts.inProgress} in progress`);
  if (counts.pending) parts.push(`${counts.pending} pending`);
  if (counts.skipped) parts.push(`${counts.skipped} skipped`);
  if (counts.failed) parts.push(`${counts.failed} failed`);
  return `Updated ${counts.total} steps (${parts.join(", ")}).`;
}

export function createUpdateStepsTool() {
  return defineTopLevelTool({
    id: UpdateStepsResult.id,
    name: "update_steps",
    description: "Atomically replace your ordered list of steps for the current work. The result records the updated list.",
    guidelines: [
      "Each call replaces the entire ordered list of steps. Pass an empty array to clear the list.",
      "Steps are linear with no IDs; place prerequisite steps earlier. Multiple steps may be in_progress concurrently.",
      "Statuses: pending (not started), in_progress (active), done (completed), skipped (omitted), failed (could not complete).",
      "In a workbench Agent conversation, the steps display clears on the next turn if every step is terminal. Pending or in_progress steps stay visible until replaced or cleared.",
    ],
    argsSchema: updateStepsArgs,
    resultSchema: UpdateStepsResult.schema,
    effect: "write",
    execution: "parallel",
    toModel: formatModelConfirmation,
    async execute({ steps }, { signal }) {
      signal.throwIfAborted();
      return { kind: "succeeded", data: { steps } };
    },
  });
}

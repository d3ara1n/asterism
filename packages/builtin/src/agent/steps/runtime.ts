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
    description: "Atomically replace your ordered list of steps for the current work, making progress visible in the interface and conversation history.",
    guidelines: [
      "Each call replaces the entire ordered list of steps. Pass an empty array to clear the list.",
      "Steps are linear with no IDs; place prerequisite steps earlier. Multiple steps may be in_progress concurrently.",
      "Statuses: pending (not started), in_progress (active), done (completed), skipped (omitted), failed (could not complete).",
      "A list whose steps are all terminal (done, skipped, or failed) clears from the interface on the next turn; a list with pending or in_progress steps remains visible across turns until replaced or cleared.",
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

import { defineMessages } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const stepsMessages = builtin.messages("en", defineMessages({
  label: { id: "steps.label", defaultMessage: "Steps" },
  update: { id: "steps.update", defaultMessage: "Update steps" },
  cleared: { id: "steps.cleared", defaultMessage: "Cleared" },
  pending: { id: "steps.pending", defaultMessage: "Pending" },
  in_progress: { id: "steps.inProgress", defaultMessage: "In progress" },
  done: { id: "steps.done", defaultMessage: "Done" },
  skipped: { id: "steps.skipped", defaultMessage: "Skipped" },
  failed: { id: "steps.failed", defaultMessage: "Failed" },
  countDone: { id: "steps.countDone", defaultMessage: "{count} done" },
  countInProgress: { id: "steps.countInProgress", defaultMessage: "{count} in progress" },
  countPending: { id: "steps.countPending", defaultMessage: "{count} pending" },
  countSkipped: { id: "steps.countSkipped", defaultMessage: "{count} skipped" },
  countFailed: { id: "steps.countFailed", defaultMessage: "{count} failed" },
  noInProgress: { id: "steps.noInProgress", defaultMessage: "No step in progress" },
  allCompleted: { id: "steps.allCompleted", defaultMessage: "All steps completed" },
  allEnded: { id: "steps.allEnded", defaultMessage: "All steps finished" },
  moreInProgress: { id: "steps.moreInProgress", defaultMessage: "+{count}" },
  endedProgress: { id: "steps.endedProgress", defaultMessage: "{ended}/{total} finished" },
}));

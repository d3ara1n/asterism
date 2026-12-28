import type { I18n } from "@asterism-app/sdk/renderer";
import { stepsMessages as messages } from "../../messages/steps";
import type { AgentStep, StepCounts } from "./contract";

export function formatStepSummary(i18n: I18n, steps: readonly AgentStep[], counts: StepCounts) {
  const current = steps.find(step => step.status === "in_progress");
  if (current) {
    const more = counts.inProgress > 1
      ? i18n.formatMessage(messages.moreInProgress, { count: counts.inProgress - 1 })
      : undefined;
    return { title: current.title, more };
  }
  if (counts.pending > 0) return { title: i18n.text(messages.noInProgress) };
  const outcome = counts.done === counts.total ? messages.allCompleted : messages.allEnded;
  return { title: i18n.text(outcome) };
}

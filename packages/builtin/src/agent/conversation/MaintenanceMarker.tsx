import { useI18n } from "@asterism-app/sdk/renderer";
import { conversationMessages } from "../../messages/conversation";
import { ExecutionErrorDetails } from "../ErrorDetails";
import { IncidentRow, OccurrenceRow } from "./Notice";
import type { TimelineItem } from "./timeline";

const labels = {
  compaction: {
    completed: conversationMessages.compactionCompleted,
    failed: conversationMessages.compactionFailed,
    cancelled: conversationMessages.compactionCancelled,
  },
  pruning: {
    failed: conversationMessages.pruningFailed,
    cancelled: conversationMessages.pruningCancelled,
  },
} as const;

/** An occurrence on the recorded timeline, distinct from the checkpoint at the retained-content boundary. */
export function MaintenanceMarker({ node }: { node: Extract<TimelineItem, { kind: "maintenance" }> }) {
  const i18n = useI18n();
  const code = node.operation === "pruning" ? "context_pruning_failed" : "context_compaction_failed";
  const details = node.details ? <ExecutionErrorDetails code={code} details={node.details} /> : undefined;
  if (node.status === "failed") {
    const message = node.details?.message ?? i18n.text(labels[node.operation].failed);
    return <IncidentRow message={message} details={details} />;
  }
  const label = node.status === "cancelled" ? i18n.text(labels[node.operation].cancelled)
    : node.operation === "compaction" ? i18n.text(labels.compaction.completed)
    : node.removed ? i18n.formatMessage(conversationMessages.pruningCompleted, { count: node.removed })
    : i18n.text(conversationMessages.pruningNoChanges);
  return <OccurrenceRow details={details}>{label}</OccurrenceRow>;
}

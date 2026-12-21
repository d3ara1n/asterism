import { useI18n } from "@asterism-app/sdk/renderer";
import { conversationMessages } from "../../messages/conversation";
import { ExecutionErrorDetails } from "../ErrorDetails";
import { IncidentBlock, OccurrenceRow } from "./Notice";
import type { TimelineItem } from "./timeline";

const labels = {
  compression: {
    completed: conversationMessages.compactionCompleted,
    failed: conversationMessages.compressionFailed,
    cancelled: conversationMessages.compressionCancelled,
  },
  pruning: {
    failed: conversationMessages.pruningFailed,
    cancelled: conversationMessages.pruningCancelled,
  },
} as const;

/** An occurrence on the recorded timeline, distinct from the checkpoint at the retained-content boundary. */
export function MaintenanceMarker({ node }: { node: Extract<TimelineItem, { kind: "maintenance" }> }) {
  const i18n = useI18n();
  const code = node.operation === "pruning" ? "context_pruning_failed" : "context_compression_failed";
  const details = node.details ? <ExecutionErrorDetails code={code} details={node.details} /> : undefined;
  const label = node.details?.code === "native_compaction_failed" ? i18n.text(conversationMessages.nativeCompactionFailed)
    : node.operation === "pruning"
    ? node.status === "completed"
      ? (node.removed ? i18n.formatMessage(conversationMessages.pruningCompleted, { count: node.removed }) : i18n.text(conversationMessages.pruningNoChanges))
      : i18n.text(labels.pruning[node.status])
    : i18n.text(labels.compression[node.status]);
  // A failed maintenance step is the one incident here; a completed or stopped one merely happened.
  return node.status === "failed"
    ? <IncidentBlock message={label} details={details} />
    : <OccurrenceRow details={details}>{label}</OccurrenceRow>;
}

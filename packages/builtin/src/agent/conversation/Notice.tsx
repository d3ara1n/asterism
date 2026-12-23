import { useI18n } from "@asterism-app/sdk/renderer";
import { Marker, MarkerContent, MarkerIcon, cn } from "@asterism-app/sdk/ui";
import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { conversationMessages } from "../../messages/conversation";
import { ExecutionErrorDetails } from "../ErrorDetails";
import type { TimelineItem } from "./timeline";
import styles from "./timeline.module.css";

import shared from "../../shared/shared.module.css";
/**
 * One occurrence on a marker row: something happened without failing, so the row carries no tone of alarm and asks
 * nothing of the reader.
 */
export function OccurrenceRow({ children, details }: { children: ReactNode; details?: ReactNode }) {
  return <Marker className={styles.occurrenceRow}>
    <MarkerIcon><Info className={shared.muted} /></MarkerIcon>
    <MarkerContent>{children}</MarkerContent>
    {details}
  </Marker>;
}

export function IncidentRow({ message, details }: { message: string; details?: ReactNode }) {
  return <p className={cn("type-body", shared.destructive)}>
    <span className={shared.preWrapAnywhere}>{message}</span>
    {details && <> {details}</>}
  </p>;
}

/** Inline feedback inside a turn states either what went wrong or what merely happened. */
export function FeedbackNotice({ node }: { node: Extract<TimelineItem, { kind: "notice" }> }) {
  const i18n = useI18n();
  if (node.form === "occurrence") {
    const message = node.omittedFiles
      ? i18n.formatMessage(conversationMessages.attachmentsOmitted, { files: node.omittedFiles.join(", ") })
      : node.message;
    return <OccurrenceRow>{message}</OccurrenceRow>;
  }
  return <IncidentRow message={node.message}
    details={node.details && <ExecutionErrorDetails code={node.code} details={node.details} />} />;
}

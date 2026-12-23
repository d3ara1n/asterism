import { useI18n } from "@asterism-app/sdk/renderer";
import { Marker, MarkerContent, MarkerIcon, StatusIcon, cn } from "@asterism-app/sdk/ui";
import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { conversationMessages } from "../../messages/conversation";
import { ExecutionErrorDetails } from "../ErrorDetails";
import { incidentMessage } from "../error-presentation";
import { BlockStateLine } from "./Disclosure";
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

/**
 * An incident is a standalone diagnostic, not a state line on the output that preceded it.
 */
export function IncidentBlock({ message, details }: { message: ReactNode; details?: ReactNode }) {
  return <div data-tone="incident" className={cn("surface-block", styles.incidentBlock)}>
    <BlockStateLine state="incident" />
    <div className={styles.incidentRow}>
      <StatusIcon tone="error" className={styles.incidentIcon} />
      <div className={styles.incidentBody}>
        <p className={shared.preWrap}>{message}</p>
        {details}
      </div>
    </div>
  </div>;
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
  return <IncidentBlock message={i18n.text(incidentMessage(node))}
    {...(node.details ? { details: <ExecutionErrorDetails code={node.code} details={node.details} /> } : {})} />;
}

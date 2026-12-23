import { useI18n } from "@asterism-app/sdk/renderer";
import { Marker, MarkerContent, MarkerIcon } from "@asterism-app/sdk/ui";
import { Info } from "lucide-react";
import { conversationMessages as messages } from "../../messages/conversation";
import { ExecutionErrorDetails } from "../ErrorDetails";
import { maintenanceFailureCode } from "../feedback";
import { noticeLevel, type NoticeItem } from "./timeline";
import shared from "../../shared/shared.module.css";

function noticeMessage(node: NoticeItem, i18n: ReturnType<typeof useI18n>) {
  if (node.kind === "notice") return node.omittedFiles
    ? i18n.formatMessage(messages.attachmentsOmitted, { files: node.omittedFiles.join(", ") })
    : node.message;
  const pruning = node.operation === "pruning";
  if (node.status === "failed" || node.status === "fallback") {
    const status = i18n.text(node.status === "fallback" ? messages.pruningFallback
      : pruning ? messages.pruningFailed : messages.compactionFailed);
    return node.details?.message ? `${status}\n${node.details.message}` : status;
  }
  if (node.status === "cancelled") return i18n.text(pruning ? messages.pruningCancelled : messages.compactionCancelled);
  if (!pruning) return i18n.text(messages.compactionCompleted);
  return node.removed ? i18n.formatMessage(messages.pruningCompleted, { count: node.removed }) : i18n.text(messages.pruningNoChanges);
}

export function Notice({ node }: { node: NoticeItem }) {
  const level = noticeLevel(node);
  const i18n = useI18n();
  const message = noticeMessage(node, i18n);
  const code = node.kind === "notice" ? node.code : maintenanceFailureCode(node.operation);
  const details = node.details && <ExecutionErrorDetails code={code} details={node.details} />;
  if (level === "info") return <Marker>
    <MarkerIcon><Info /></MarkerIcon>
    <MarkerContent>{message}</MarkerContent>
    {details}
  </Marker>;
  return <p className={level === "warning" ? shared.warning : shared.destructive}>
    <span className={shared.srOnly}>{i18n.text(level === "warning" ? messages.warningLabel : messages.errorLabel)} </span>
    <span className={shared.preWrapAnywhere}>{message}</span>
    {details && <> {details}</>}
  </p>;
}

import { useI18n } from "@asterism-app/sdk/renderer";
import { Marker, MarkerContent, MarkerIcon } from "@asterism-app/sdk/ui";
import { Info } from "lucide-react";
import { conversationMessages as messages } from "../../messages/conversation";
import { ExecutionErrorDetails } from "../ErrorDetails";
import { noticeLevel, type NoticeItem } from "./timeline";
import shared from "../../shared/shared.module.css";

function noticeMessage(node: NoticeItem, i18n: ReturnType<typeof useI18n>) {
  if (node.kind === "notice") return node.omittedFiles
    ? i18n.formatMessage(messages.attachmentsOmitted, { files: node.omittedFiles.join(", ") })
    : node.message;
  const pruning = node.operation === "pruning";
  if (node.status === "failed" || node.status === "fallback")
    return node.details?.message ?? i18n.text(pruning ? messages.pruningFailed : messages.compactionFailed);
  if (node.status === "cancelled") return i18n.text(pruning ? messages.pruningCancelled : messages.compactionCancelled);
  if (!pruning) return i18n.text(messages.compactionCompleted);
  return node.removed ? i18n.formatMessage(messages.pruningCompleted, { count: node.removed }) : i18n.text(messages.pruningNoChanges);
}

export function Notice({ node }: { node: NoticeItem }) {
  const level = noticeLevel(node);
  const message = noticeMessage(node, useI18n());
  const code = node.kind === "notice" ? node.code
    : node.operation === "pruning" ? "context_pruning_failed" : "context_compaction_failed";
  const details = node.details && <ExecutionErrorDetails code={code} details={node.details} />;
  if (level === "info") return <Marker>
    <MarkerIcon><Info /></MarkerIcon>
    <MarkerContent>{message}</MarkerContent>
    {details}
  </Marker>;
  return <p className={level === "warning" ? shared.warning : shared.destructive}>
    <span className={shared.preWrapAnywhere}>{message}</span>
    {details && <> {details}</>}
  </p>;
}

import { useContext, useMemo, useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@asterism-app/sdk/renderer";
import { cn, formatCount, IconButton, Separator } from "@asterism-app/sdk/ui";
import { turnMetricMessages as messages } from "../../messages/turn-metrics";
import type { TurnMetricsData } from "./turn-metrics";
import { TurnMetrics } from "./TurnMetrics";
import { MessageTimestamp } from "./MessageTimestamp";
import { replyCharacters } from "./reply-characters";
import { TurnChangesButton } from "./TurnChanges";
import { TurnScheduledButton, TurnSentButton } from "./TurnReports";
import type { TurnReports } from "./turn-reports";

import { ConversationShareContext } from "./share/share-context";
import { shareMessages } from "../../messages/share";
import styles from "./blocks.module.css";

import shared from "../../shared/shared.module.css";
export function TurnFooter({ inputId, metrics, changes, sent, scheduled, incomplete, replyMarkdown, replyCreatedAt }: TurnReports & {
  inputId: string; metrics: TurnMetricsData; incomplete: boolean; replyMarkdown: string | null; replyCreatedAt: string | null;
}) {
  const share = useContext(ConversationShareContext);
  const i18n = useI18n();
  const characters = useMemo(() => replyMarkdown === null ? null : replyCharacters(replyMarkdown), [replyMarkdown]);
  return <div className={styles.turnFooter}>
    {/* Measurements describe how the turn ran; reports describe what it did. */}
    <div className={styles.turnFooterSummary}>
      <TurnMetrics metrics={metrics} incomplete={incomplete} />
      {(changes || sent.length > 0 || scheduled.length > 0) && <Separator orientation="vertical" className={styles.turnFooterDivider} />}
      {changes && <TurnChangesButton changes={changes} />}
      {sent.length > 0 && <TurnSentButton reports={sent} />}
      {scheduled.length > 0 && <TurnScheduledButton reports={scheduled} />}
    </div>
    {replyMarkdown !== null && <div className={shared.row}>
      {replyCreatedAt !== null && <MessageTimestamp createdAt={replyCreatedAt} />}
      {characters !== null && <span className={cn("type-caption", shared.tabular, shared.shrink)}>
        {i18n.formatMessage(messages.replyCharacters, { count: characters, value: formatCount(characters) })}
      </span>}
      <div className={styles.turnFooterActions}>
        <CopyReply markdown={replyMarkdown} />
        {share && <IconButton size="icon-xs" label={i18n.text(shareMessages.share)} onClick={event => share(`turn-metrics:${inputId}`, event.currentTarget)}><Share2 /></IconButton>}
      </div>
    </div>}
  </div>;
}

function CopyReply({ markdown }: { markdown: string }) {
  const i18n = useI18n();
  const [copying, setCopying] = useState(false);
  const copy = async () => {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(markdown);
      toast.success(i18n.text(messages.copied));
    } catch (error) {
      console.error("Reply could not be copied.", error);
      toast.error(i18n.text(messages.copyFailed));
    } finally {
      setCopying(false);
    }
  };
  return <IconButton size="icon-xs"
    label={i18n.text(messages.copyReply)} disabled={copying} onClick={() => { void copy(); }}>
    <Copy />
  </IconButton>;
}

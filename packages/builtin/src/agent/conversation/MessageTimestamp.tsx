import { TooltipHint, cn, useVisibleClock } from "@asterism-app/sdk/ui";
import { useCardPresentationActive, useI18n } from "@asterism-app/sdk/renderer";
import { conversationMessages as messages } from "../../messages/conversation";
import { formatRelativeMessageTime } from "./message-time";
import shared from "../../shared/shared.module.css";

export function MessageTimestamp({ createdAt }: { createdAt: string }) {
  const i18n = useI18n();
  const now = useVisibleClock(60_000, useCardPresentationActive());
  const at = Date.parse(createdAt);
  const fullTime = i18n.formatDate(at, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short",
  });
  return <TooltipHint content={fullTime}><time dateTime={createdAt} className={cn("type-caption", shared.tabular)}>
    {formatRelativeMessageTime(i18n.locale, at, now, i18n.text(messages.justNow))}
  </time></TooltipHint>;
}

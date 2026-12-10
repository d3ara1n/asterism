import { TooltipHint, cn } from "@asterism-app/sdk/ui";
import { useI18n } from "@asterism-app/sdk/renderer";
import { messageTimeOptions } from "./message-time";
import shared from "../../shared/shared.module.css";

export function MessageTimestamp({ createdAt }: { createdAt: string }) {
  const i18n = useI18n();
  const date = new Date(createdAt);
  const fullTime = i18n.formatDate(date.getTime(), {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short",
  });
  return <TooltipHint content={fullTime}><time dateTime={createdAt} className={cn("type-caption", shared.tabular)}>
    {i18n.formatDate(date.getTime(), messageTimeOptions(date, new Date()))}
  </time></TooltipHint>;
}

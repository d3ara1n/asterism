import { TooltipHint, cn } from "@asterism-app/sdk/ui";
import { useI18n } from "@asterism-app/sdk/renderer";
import type { AgentMessageSender } from "@asterism-app/builtin-api/contracts";
import { messageAppearance, messageSenderLabel } from "../message-presentation";
import shared from "../../shared/shared.module.css";
import styles from "./timeline.module.css";

/** Full message header; compact views use the same source presentation. */
export function MessageSender({ sender }: { sender: AgentMessageSender }) {
  const i18n = useI18n();
  const name = i18n.text(messageSenderLabel(sender));
  if (sender.kind === "user") return <p className={cn("type-label", styles.senderUser)}>{name}</p>;
  const { Icon } = messageAppearance[sender.kind];
  return <p className={cn("type-label", shared.rowSm)}>
    <Icon size={14} className={shared.shrink} aria-hidden="true" />
    <TooltipHint content={name}><span className={shared.truncate}>{name}</span></TooltipHint>
  </p>;
}

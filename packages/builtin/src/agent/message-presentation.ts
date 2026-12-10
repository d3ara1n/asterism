import { Bot, User, Zap } from "lucide-react";
import { withValues, type UiText } from "@asterism-app/sdk/contracts";
import type { AgentMessageSender } from "@asterism-app/builtin-api/contracts";
import { conversationMessages } from "../messages/conversation.ts";

/** Message source icons are shared by conversation, drafts, share, and history. */
export const messageAppearance = {
  user: { Icon: User },
  agent: { Icon: Bot },
  event: { Icon: Zap },
} satisfies Record<AgentMessageSender["kind"], { Icon: typeof User }>;

/** Saved names identify sources consistently across full messages and compact previews. */
export function messageSenderLabel(sender: AgentMessageSender): UiText {
  switch (sender.kind) {
    case "user": return conversationMessages.you;
    case "agent": return `${sender.name}${sender.mesh?.id ? ` [${sender.mesh.id}]` : ""}`;
    case "event": return withValues(conversationMessages.eventSource, { name: sender.name });
  }
}

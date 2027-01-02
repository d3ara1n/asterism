import { Shrink } from "lucide-react";
import { toast } from "sonner";
import { useI18n, useRendererResource } from "@asterism-app/sdk/renderer";
import { useSettingsAction } from "@asterism-app/sdk/ui";
import { commandMessages } from "../../messages/command";
import { conversationMessages } from "../../messages/conversation";
import { CompactAgentConversation } from "../compaction-contract";
import { useConversationInteraction } from "../conversation/interaction";
import { usePeekCommand } from "../peek/commands";
import type { CommandContribution, CommandHost } from "./CommandPalette";

/** Conversation operations share one root group; Peek still owns its retained exchange and panel. */
export function useConversationCommands(host: CommandHost): CommandContribution {
  const i18n = useI18n();
  const object = useRendererResource();
  const interaction = useConversationInteraction();
  const peek = usePeekCommand(host);
  const { run, busy } = useSettingsAction(commandMessages.compactFailed, message => { toast.error(i18n.text(message)); });
  const compaction = conversationMessages.recordContextCompaction;
  const canCompact = interaction.executionState !== "running" && interaction.writable;
  return {
    busy,
    groups: [{
      id: "conversation", heading: i18n.text(commandMessages.conversation),
      entries: [peek.entry, {
        id: "conversation/compact", label: i18n.text(commandMessages.compact), icon: <Shrink />,
        keywords: [i18n.text(compaction), compaction.defaultMessage],
        when: canCompact, disabled: busy,
        onSelect: () => {
          if (!canCompact) return;
          void run(async () => {
            const receipt = await object.invoke(CompactAgentConversation, {});
            if (!receipt.ok) {
              if (receipt.error.code !== "nothing_to_compact") throw receipt.error;
              toast.info(i18n.text(receipt.error.display ?? receipt.error.message));
            }
          }).then(result => { if (result) host.close(); });
        },
      }],
    }],
    panels: { peek: peek.panel },
  };
}

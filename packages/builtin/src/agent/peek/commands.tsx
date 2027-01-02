import { ScanSearch } from "lucide-react";
import { useI18n, useRendererResource } from "@asterism-app/sdk/renderer";
import { peekMessages } from "../../messages/peek";
import type { CommandEntry, CommandHost, CommandPanelDefinition } from "../command/CommandPalette";
import { PeekPanel } from "./PeekPanel";

/** Each opening starts a fresh ephemeral Peek session; closing the panel stops and discards it. */
export function usePeekCommand(host: CommandHost): { entry: CommandEntry; panel: CommandPanelDefinition } {
  const i18n = useI18n();
  const object = useRendererResource();
  const title = i18n.text(peekMessages.explain);
  return {
    entry: {
      id: "peek/explain", label: title, icon: <ScanSearch />,
      disabled: !object.view.ready, onSelect: () => host.openPanel("peek"),
    },
    panel: {
      title,
      icon: <ScanSearch />,
      render: () => <PeekPanel ready={object.view.ready} />,
    },
  };
}

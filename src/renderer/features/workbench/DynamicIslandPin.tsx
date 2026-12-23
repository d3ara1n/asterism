import type { WorkbenchObject } from "@asterism-app/runtime/shared/workbench";
import { ActionMenuItem } from "@asterism-app/ui/ui/action-menu";
import { StatefulIconButton } from "@asterism-app/ui/ui/stateful-button";
import { useSettingsAction } from "@asterism-app/ui/use-settings-action";
import { Pin, PinOff } from "lucide-react";
import { useDynamicIslandState } from "../../app/dynamic-island";
import { host } from "../../host";
import { dynamicIslandSettingsMessages as messages } from "../../messages/dynamic-island-settings";
import { useI18n } from "../../shared/i18n";
import { toast } from "../../shared/toast";
import { useWorkbench } from "./context";

export function DynamicIslandPin({ object, menu = false }: { object: WorkbenchObject; menu?: boolean }) {
  const { session, ready } = useWorkbench();
  const i18n = useI18n();
  const state = useDynamicIslandState();
  const { run, busy } = useSettingsAction(messages.pinFailed, message => toast.error(i18n.text(message)));
  const desktop = host.dynamicIsland;
  if (!desktop || !state?.enabled) return null;
  const resource = { sessionId: session.id, id: object.id, kind: object.kind };
  const pinned = state.pins.some(pin => pin.resource.sessionId === session.id && pin.resource.id === object.id);
  const toggle = () => { void run(() => desktop.pin({ resource, title: object.title }, !pinned)); };
  const label = i18n.text(pinned ? messages.unpin : messages.pin);
  const icon = pinned ? <PinOff /> : <Pin />;
  return menu
    ? <ActionMenuItem disabled={!ready || busy} onSelect={toggle}>{icon}{label}</ActionMenuItem>
    : <StatefulIconButton size="icon-xs" disabled={!ready} busy={busy} label={label} onClick={toggle}>{icon}</StatefulIconButton>;
}

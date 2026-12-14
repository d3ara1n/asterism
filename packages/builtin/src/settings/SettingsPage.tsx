import { useRef } from "react";
import { Bot, Cpu, Globe, PanelsTopLeft, MessageSquare } from "lucide-react";
import { useI18n, useRendererConfiguration, type PluginSettingsPage } from "@asterism-app/sdk/renderer";
import { BuiltinSettings, settingsMessages as messages } from "./contract";
import { Item, ItemContent, ItemTitle, ItemActions, ItemGroup, ItemSeparator, OptimisticSwitch, StatefulButton, Alert, AlertDescription, Spinner, useSettingsAction, cn } from "@asterism-app/sdk/ui";
import type { UiText } from "@asterism-app/sdk/contracts";
import { RolesSettings } from "../configuration/RolesSettings";
import { AgentsSettings } from "../configuration/AgentsSettings";
import { rolesMessages } from "../messages/roles";
import { agentsMessages } from "../messages/agents";
import { savedTextMessages } from "../messages/saved-text";
import { SavedTextSettings } from "../saved-text/SavedTextSettings";
import { browserMessages } from "../messages/browser";
import { BrowserSettingsPage } from "../browser/BrowserSettings";
import styles from "./settings.module.css";

import shared from "../shared/shared.module.css";
/** Each page changes only its own configuration; services remain independent of the mounted page. */
function ToolCallSettingsPage() {
  const i18n = useI18n();
  const config = useRendererConfiguration(BuiltinSettings);
  const { run: retryRefresh, commit, busy, error } = useSettingsAction(messages.saveFailed);
  const latestRef = useRef(config.value);
  const seenRef = useRef(config.value);
  if (seenRef.current !== config.value) {
    seenRef.current = config.value;
    latestRef.current = config.value;
  }
  const row = (key: "showCallDetails" | "autoExpand" | "autoCollapse", label: UiText) => <Item key={key}>
    <ItemContent><ItemTitle>{i18n.text(label)}</ItemTitle></ItemContent>
    <ItemActions><OptimisticSwitch checked={config.value[key]} disabled={!config.ready} aria-label={i18n.text(label)}
      onCommit={checked => commit(async () => {
        const next = { ...latestRef.current, [key]: checked };
        await config.save(next);
        latestRef.current = next;
      })} /></ItemActions>
  </Item>;
  return <div className={styles.page}>
    <section className={shared.toolStack}>
      <h3 className="type-section">{i18n.text(messages.visibleContent)}</h3>
      <ItemGroup className="surface-group">{row("showCallDetails", messages.callDetails)}</ItemGroup>
    </section>
    <section className={shared.toolStack}>
      <h3 className="type-section">{i18n.text(messages.streaming)}</h3>
      <ItemGroup className="surface-group">{row("autoExpand", messages.autoExpand)}<ItemSeparator />{row("autoCollapse", messages.autoCollapse)}</ItemGroup>
    </section>
    {(error || config.error) && <Alert variant="destructive"><AlertDescription>{i18n.text(error ?? config.error!)}
      <StatefulButton variant="outline" size="sm" busy={busy} onClick={() => { void retryRefresh(config.refresh); }}>{i18n.text(messages.retry)}</StatefulButton>
    </AlertDescription></Alert>}
    {config.status === "invalid" && <Alert><AlertDescription>{i18n.text(messages.invalid)}</AlertDescription></Alert>}
    {!config.ready && !config.error && <p className={cn("type-caption", shared.row)}><Spinner />{i18n.text(messages.loading)}</p>}
  </div>;
}
export const builtinSettingsPages: readonly PluginSettingsPage[] = [
  { id: "roles", title: rolesMessages.title, summary: rolesMessages.overviewSummary, icon: Cpu, Body: RolesSettings },
  { id: "agents", title: agentsMessages.agents, summary: agentsMessages.overviewSummary, icon: Bot, Body: AgentsSettings },
  { id: "streaming", title: messages.toolCallView, summary: messages.toolCallViewSummary, icon: PanelsTopLeft, Body: ToolCallSettingsPage },
  { id: "saved-text", title: savedTextMessages.title, summary: savedTextMessages.summary, icon: MessageSquare, Body: SavedTextSettings },
  { id: "browser", title: browserMessages.settingsTitle, summary: browserMessages.settingsSummary, icon: Globe, Body: BrowserSettingsPage },
];

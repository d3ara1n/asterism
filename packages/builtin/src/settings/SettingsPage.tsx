import { Bot, Cpu, PanelsTopLeft, MessageSquare } from "lucide-react";
import { useI18n, useRendererConfiguration, type PluginSettingsPage } from "@asterism-app/sdk/renderer";
import { BuiltinSettings, settingsMessages as messages } from "./contract";
import { Item, ItemContent, ItemDescription, ItemTitle, ItemActions, ItemGroup, ItemSeparator } from "@asterism-app/ui/ui/item";
import { Switch } from "@asterism-app/ui/ui/switch";
import { Button } from "@asterism-app/ui/ui/button";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { useSettingsAction } from "@asterism-app/ui/use-settings-action";
import type { UiText } from "@asterism-app/sdk/contracts";
import { RolesSettings } from "../configuration/RolesSettings";
import { AgentsSettings } from "../configuration/AgentsSettings";
import { rolesMessages } from "../messages/roles";
import { agentsMessages } from "../messages/agents";
import { savedTextMessages } from "../messages/saved-text";
import { SavedTextSettings } from "../saved-text/SavedTextSettings";

/** Each page changes only its own configuration; services remain independent of the mounted page. */
function ViewsSettingsPage() {
  const i18n = useI18n();
  const config = useRendererConfiguration(BuiltinSettings);
  const { run: save, busy, error } = useSettingsAction(messages.saveFailed);
  const row = (key: "showCallDetails" | "autoExpand" | "autoCollapse" | "tabbedFileEditor", label: UiText, description?: UiText) => <Item key={key}>
    <ItemContent>
      <ItemTitle>{i18n.text(label)}</ItemTitle>
      {description && <ItemDescription>{i18n.text(description)}</ItemDescription>}
    </ItemContent>
    <ItemActions><Switch checked={config.value[key]} disabled={busy || !config.ready} aria-label={i18n.text(label)}
      onCheckedChange={checked => { void save(() => config.save({ ...config.value, [key]: checked })); }} /></ItemActions>
  </Item>;
  return <div className="flex flex-col gap-6">
    <section className="space-y-2">
      <h3 className="type-section">{i18n.text(messages.visibleContent)}</h3>
      <ItemGroup className="surface-group">{row("showCallDetails", messages.callDetails)}</ItemGroup>
    </section>
    <section className="space-y-2">
      <h3 className="type-section">{i18n.text(messages.streaming)}</h3>
      <ItemGroup className="surface-group">{row("autoExpand", messages.autoExpand)}<ItemSeparator />{row("autoCollapse", messages.autoCollapse)}</ItemGroup>
    </section>
    <section className="space-y-2">
      <h3 className="type-section">{i18n.text(messages.fileEditor)}</h3>
      <ItemGroup className="surface-group">{row("tabbedFileEditor", messages.tabbedFileEditor, messages.tabbedFileEditorHint)}</ItemGroup>
    </section>
    {(error || config.error) && <Alert variant="destructive"><AlertDescription>{i18n.text(error ?? config.error!)}
      <Button variant="outline" size="sm" disabled={busy} onClick={() => { void save(config.refresh); }}>{i18n.text(messages.retry)}</Button>
    </AlertDescription></Alert>}
    {config.status === "invalid" && <Alert><AlertDescription>{i18n.text(messages.invalid)}</AlertDescription></Alert>}
    {!config.ready && !config.error && <p className="type-caption flex items-center gap-2"><Spinner />{i18n.text(messages.loading)}</p>}
  </div>;
}
export const builtinSettingsPages: readonly PluginSettingsPage[] = [
  { id: "roles", title: rolesMessages.title, summary: rolesMessages.overviewSummary, icon: Cpu, Body: RolesSettings },
  { id: "agents", title: agentsMessages.agents, summary: agentsMessages.overviewSummary, icon: Bot, Body: AgentsSettings },
  { id: "streaming", title: messages.views, summary: messages.viewsSummary, icon: PanelsTopLeft, Body: ViewsSettingsPage },
  { id: "saved-text", title: savedTextMessages.title, summary: savedTextMessages.summary, icon: MessageSquare, Body: SavedTextSettings },
];

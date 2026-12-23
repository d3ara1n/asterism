import { useRef } from "react";
import { Bot, Cpu, Globe, MessagesSquare, MessageSquare } from "lucide-react";
import { useI18n, useRendererApplication, useRendererConfiguration, type PluginSettingsPage } from "@asterism-app/sdk/renderer";
import { BuiltinSettings, settingsMessages as messages } from "./contract";
import {
  Item, ItemContent, ItemTitle, ItemDescription, ItemActions, ItemGroup, ItemSeparator, OptimisticSwitch,
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem, useOptimisticValue,
  StatefulButton, Alert, AlertDescription, Spinner, useSettingsAction, cn,
} from "@asterism-app/sdk/ui";
import type { UiText } from "@asterism-app/sdk/contracts";
import { RolesSettings } from "../configuration/RolesSettings";
import { AgentsSettings } from "../configuration/AgentsSettings";
import { rolesMessages } from "../messages/roles";
import { agentsMessages } from "../messages/agents";
import { conversationMessages } from "../messages/conversation";
import { savedTextMessages } from "../messages/saved-text";
import { SavedTextSettings } from "../saved-text/SavedTextSettings";
import { browserMessages } from "../messages/browser";
import { BrowserSettingsPage } from "../browser/BrowserSettings";
import styles from "./settings.module.css";

import shared from "../shared/shared.module.css";
/** Each page changes only its own configuration; services remain independent of the mounted page. */
function ConversationSettingsPage() {
  const i18n = useI18n();
  const { capabilities } = useRendererApplication();
  const config = useRendererConfiguration(BuiltinSettings);
  const { run: retryRefresh, commit, busy, error } = useSettingsAction(messages.saveFailed);
  const latestRef = useRef(config.value);
  const seenRef = useRef(config.value);
  if (seenRef.current !== config.value) {
    seenRef.current = config.value;
    latestRef.current = config.value;
  }
  const update = (changes: Partial<typeof config.value>) => commit(async () => {
    const next = { ...latestRef.current, ...changes };
    await config.save(next);
    latestRef.current = next;
  });
  const [mode, setMode] = useOptimisticValue(config.value.runningSendMode, runningSendMode => update({ runningSendMode }));
  const modeLabel = i18n.text(messages.runningSendMode);
  const row = (key: "inputPrediction" | "islandSummaries" | "showCallDetails" | "autoExpand" | "autoCollapse", label: UiText, hint?: UiText) => <Item key={key}>
    <ItemContent><ItemTitle>{i18n.text(label)}</ItemTitle>
      {hint && <ItemDescription>{i18n.text(hint)}</ItemDescription>}
    </ItemContent>
    <ItemActions><OptimisticSwitch checked={config.value[key]} disabled={!config.ready} aria-label={i18n.text(label)}
      onCommit={checked => update({ [key]: checked })} /></ItemActions>
  </Item>;
  return <div className={styles.page}>
    <section className={shared.toolStack}>
      <h3 className="type-section">{i18n.text(messages.messageInput)}</h3>
      <ItemGroup className="surface-group">
        <Item>
          <ItemContent>
            <ItemTitle>{modeLabel}</ItemTitle>
            <ItemDescription>{i18n.text(mode === "steer" ? conversationMessages.draftSteerHint : conversationMessages.draftFollowHint)}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Select value={mode} disabled={!config.ready} onValueChange={value => setMode(value as typeof mode)}>
              <SelectTrigger aria-label={modeLabel}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="steer">{i18n.text(conversationMessages.draftSteer)}</SelectItem>
                <SelectItem value="follow">{i18n.text(conversationMessages.draftFollow)}</SelectItem>
              </SelectContent>
            </Select>
          </ItemActions>
        </Item>
        <ItemSeparator />
        {row("inputPrediction", messages.inputPrediction, messages.inputPredictionHint)}
      </ItemGroup>
    </section>
    <section className={shared.toolStack}>
      <h3 className="type-section">{i18n.text(messages.toolCalls)}</h3>
      <ItemGroup className="surface-group">{row("showCallDetails", messages.callDetails)}</ItemGroup>
    </section>
    <section className={shared.toolStack}>
      <h3 className="type-section">{i18n.text(messages.streaming)}</h3>
      <ItemGroup className="surface-group">{row("autoExpand", messages.autoExpand)}<ItemSeparator />{row("autoCollapse", messages.autoCollapse)}</ItemGroup>
    </section>
    {capabilities?.dynamicIsland === true && <section className={shared.toolStack}>
      <h3 className="type-section">{i18n.text(messages.dynamicIsland)}</h3>
      <ItemGroup className="surface-group">{row("islandSummaries", messages.islandSummaries, messages.islandSummariesHint)}</ItemGroup>
    </section>}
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
  { id: "conversation", title: messages.conversation, summary: messages.conversationSummary, icon: MessagesSquare, Body: ConversationSettingsPage },
  { id: "saved-text", title: savedTextMessages.title, summary: savedTextMessages.summary, icon: MessageSquare, Body: SavedTextSettings },
  { id: "browser", title: browserMessages.settingsTitle, summary: browserMessages.settingsSummary, icon: Globe, Body: BrowserSettingsPage },
];

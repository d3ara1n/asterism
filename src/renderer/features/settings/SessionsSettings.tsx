import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Fragment, createContext, useContext, useRef, useState } from "react";
import { ArchiveRestore, Trash2 } from "lucide-react";
import type { AppSnapshot } from "@asterism-app/runtime/shared/contracts";
import type { SessionResult } from "@asterism-app/runtime/shared/session";
import { settingsMessages } from "../../messages/settings";
import { useI18n } from "../../shared/i18n";
import { useIsland } from "../../shared/weave/Weave";
import { IslandPanel, panelIslandWidth } from "../../shared/weave/IslandPanel";
import { Button } from "@asterism-app/ui/ui/button";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { useOptimisticValue } from "@asterism-app/ui/optimistic-value";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemSeparator, ItemTitle } from "@asterism-app/ui/ui/item";
import { PanelList, type PanelListEntry } from "@asterism-app/ui/ui/panel-list";
import { EmptyState } from "@asterism-app/ui/ui/empty-state";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@asterism-app/ui/ui/select";
import { sessionLifecycleDays, sessionLifecycleDaysSchema, type SessionLifecycle } from "@asterism-app/runtime/shared/configuration";
import { useConfigurationAction, useSettingsConfiguration } from "../configuration/state";
import { ConfigurationActionError, ReadStatus } from "../configuration/forms";
import { Section, Row } from "@asterism-app/ui/settings-layout";
import { existingFolder } from "../folders/context";

/** Application data needed for session management: the application layer owns the session catalog and rereads it after restoration. */
export interface SessionArchive {
  snapshot: AppSnapshot | null;
  restore(sessionId: string): Promise<SessionResult>;
}
export const SessionArchiveContext = createContext<SessionArchive | null>(null);
function useSessionArchive(): SessionArchive {
  const value = useContext(SessionArchiveContext);
  if (!value) throw new Error("SessionArchiveContext is unavailable.");
  return value;
}

/** Lifecycle preferences and catalog counts share general settings; the recycle bin opens in its own island. */
export function SessionsSettings() {
  const i18n = useI18n();
  const island = useIsland();
  const { snapshot } = useSessionArchive();
  const { snapshot: configuration, readError, load } = useSettingsConfiguration();
  const { commit, error } = useConfigurationAction("inline");
  const lifecycle = configuration?.sessionLifecycle;
  const lifecycleRef = useRef(lifecycle);
  const seenLifecycleRef = useRef(lifecycle);
  if (seenLifecycleRef.current !== lifecycle) {
    seenLifecycleRef.current = lifecycle;
    lifecycleRef.current = lifecycle;
  }
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const save = (key: keyof SessionLifecycle, value: string) => {
    const days = sessionLifecycleDaysSchema.parse(value === "never" ? null : Number(value));
    const task = queueRef.current.then(async () => {
      const current = lifecycleRef.current;
      if (!current) return;
      const receipt = await commit({ type: "sessionLifecycle.set", value: { ...current, [key]: days } });
      if (receipt) lifecycleRef.current = receipt.snapshot.sessionLifecycle;
    });
    queueRef.current = task.catch(() => {});
    return task;
  };
  const archived = snapshot?.archivedSessions.length ?? 0;
  return <Section title={i18n.text(settingsMessages.conversationsTitle)}>
    <ReadStatus loaded={!!configuration} error={readError} onRetry={() => void load()} />
    <ItemGroup className="surface-group">
      {(["sleepDays", "archiveDays", "retentionDays"] as const).map(key => <Fragment key={key}>
        <Row label={i18n.text(settingsMessages[key])}>
          <LifecycleSelect value={lifecycle?.[key]} disabled={!lifecycle}
            label={i18n.text(settingsMessages[key])} onCommit={value => save(key, value)} />
        </Row>
        <ItemSeparator />
      </Fragment>)}
      <Row label={i18n.formatMessage(settingsMessages.conversationCount, { count: snapshot?.sessions.length ?? 0 })}
        hint={i18n.formatMessage(settingsMessages.archivedCount, { count: archived })}>
        <Button size="sm" variant="outline" disabled={!snapshot} aria-pressed={island.has("recycle-bin")}
          onClick={event => void island.open({ key: "recycle-bin", label: settingsMessages.recycleBin, width: panelIslandWidth,
            origin: event.currentTarget, render: () => <RecycleBin /> })}>
          <Trash2 />{i18n.text(settingsMessages.recycleBin)}
        </Button>
      </Row>
    </ItemGroup>
    <ConfigurationActionError error={error} />
  </Section>;
}

function LifecycleSelect({ value, disabled, label, onCommit }: {
  value: SessionLifecycle["sleepDays"] | undefined; disabled: boolean; label: string; onCommit: (value: string) => Promise<unknown>;
}) {
  const i18n = useI18n();
  const serialized = value === undefined ? "" : value === null ? "never" : String(value);
  const [optimistic, setOptimistic] = useOptimisticValue(serialized, onCommit);
  return <Select value={optimistic} disabled={disabled} onValueChange={setOptimistic}>
    <SelectTrigger className="w-36" aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent><SelectGroup>
      {sessionLifecycleDays.map(days => <SelectItem key={days} value={String(days)}>
        {i18n.formatMessage(settingsMessages.lifecycleDays, { days })}
      </SelectItem>)}
      <SelectItem value="never">{i18n.text(settingsMessages.lifecycleNever)}</SelectItem>
    </SelectGroup></SelectContent>
  </Select>;
}

/** Recycle bin: lists archived sessions themselves and offers restoration; startup cleanup removes them after the grace period. */
function RecycleBin() {
  const i18n = useI18n();
  const { snapshot, restore } = useSessionArchive();
  const [pending, setPending] = useState<string | null>(null);
  const sessions = snapshot?.archivedSessions ?? [];
  const entries: PanelListEntry<(typeof sessions)[number]>[] = sessions.map(session => ({ kind: "item", key: session.id, item: session }));
  return <IslandPanel layout="fill" title={i18n.text(settingsMessages.recycleBin)}
    description={sessions.length ? i18n.formatMessage(settingsMessages.archivedCount, { count: sessions.length }) : undefined}>
    <PanelList entries={entries}
      state={!snapshot ? <EmptyState icon={<Spinner />} label={i18n.text(commonMessages.loading)} />
        : !sessions.length ? <EmptyState icon={<Trash2 />} label={i18n.text(settingsMessages.recycleBinEmpty)} /> : null}
      renderItem={session => {
        const folder = existingFolder(snapshot?.folders ?? [], session.folder_id);
        return <Item size="sm">
          <ItemContent className="min-w-0">
            <TooltipHint content={session.title}><ItemTitle className="block truncate">{session.title}</ItemTitle></TooltipHint>
            <ItemDescription className="truncate">{folder ? <>{folder.name}{" · "}</> : null}{i18n.formatMessage(settingsMessages.archivedAt,
              { date: i18n.formatDate(Date.parse(session.archived_at), { dateStyle: "medium", timeStyle: "short" }) })}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <StatefulButton size="sm" variant="ghost" busy={pending === session.id} disabled={pending !== null && pending !== session.id}
              aria-label={i18n.formatMessage(settingsMessages.restoreConversationLabel, { title: session.title })}
              onClick={() => { setPending(session.id); void restore(session.id).finally(() => setPending(null)); }}>
              <ArchiveRestore />{i18n.text(settingsMessages.restoreConversation)}
            </StatefulButton>
          </ItemActions>
        </Item>;
      }} />
  </IslandPanel>;
}

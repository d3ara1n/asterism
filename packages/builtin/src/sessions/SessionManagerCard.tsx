import { useState, useSyncExternalStore } from "react";
import { RefreshCw, Folder, CheckCircle2, Flame } from "lucide-react";
import { toast } from "sonner";
import { CardHeader, useI18n, useRendererCalls, useRendererObject } from "@asterism-app/sdk/renderer";
import { ScrollArea } from "@asterism-app/ui/ui/scroll-area";
import { IconButton } from "@asterism-app/ui/ui/icon-button";
import { failureDisplay } from "@asterism-app/ui/error-display";
import { RefreshSessionManager, type SessionManagerCardData } from "./contract";
import { sessionManagerMessages as messages } from "../messages/sessions";

type SnapshotStore = {
  base: SessionManagerCardData;
  value: SessionManagerCardData;
  listeners: Set<() => void>;
};

const refreshed = new Map<string, SnapshotStore>();

function storeKey(sessionId: string, objectId: string): string {
  return `${sessionId}:${objectId}`;
}

function useLiveCardData(initial: SessionManagerCardData): SessionManagerCardData {
  const { ref } = useRendererObject();
  const key = storeKey(ref.sessionId, ref.id);
  const latest = useSyncExternalStore(
    listener => {
      let store = refreshed.get(key);
      if (!store) {
        store = { base: initial, value: initial, listeners: new Set() };
        refreshed.set(key, store);
      }
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
        if (store.listeners.size === 0) refreshed.delete(key);
      };
    },
    () => {
      const store = refreshed.get(key);
      return store && store.base === initial ? store.value : null;
    },
  );
  return latest ?? initial;
}

function publishCardData(sessionId: string, objectId: string, base: SessionManagerCardData, value: SessionManagerCardData): void {
  const key = storeKey(sessionId, objectId);
  const existing = refreshed.get(key);
  if (!existing) {
    refreshed.set(key, { base, value, listeners: new Set() });
    return;
  }
  existing.base = base;
  existing.value = value;
  for (const listener of existing.listeners) listener();
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="surface-group flex min-w-0 flex-col gap-0.5 px-2.5 py-2">
    <dt className="type-label truncate">{label}</dt>
    <dd className="type-body truncate font-medium tabular-nums">{value}</dd>
  </div>;
}

export function SessionManagerHeader({ data: initial }: { data: SessionManagerCardData }) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const { ref } = useRendererObject();
  const data = useLiveCardData(initial);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const next = await calls.invoke(RefreshSessionManager, {}, { object: ref });
      publishCardData(ref.sessionId, ref.id, initial, next);
    } catch (error) {
      toast.error(i18n.text(failureDisplay(error, messages.refreshFailed)));
    } finally {
      setRefreshing(false);
    }
  };

  const totalSessions = data.counts.active + data.counts.sleeping + data.counts.archived;
  return <CardHeader
    summary={data.counts.folders > 0
      ? i18n.formatMessage(messages.workspaceSummary, { sessions: totalSessions, folders: data.counts.folders })
      : i18n.formatMessage(messages.sessionCount, { count: totalSessions })}
    status={data.current.keepAwake ? { tone: "neutral", label: i18n.text(messages.keepAwake) } : undefined}
    actions={<IconButton
      label={i18n.text(messages.refresh)}
      disabled={refreshing}
      onClick={() => void onRefresh()}
    >
      <RefreshCw className={refreshing ? "size-3.5 animate-spin" : "size-3.5"} />
    </IconButton>}
  />;
}

export function SessionManagerCard({ data: initial }: { data: SessionManagerCardData }) {
  const i18n = useI18n();
  const data = useLiveCardData(initial);
  const { current, counts } = data;

  return <ScrollArea className="nodrag nopan min-h-0 min-w-0 flex-1">
    <div className="flex min-w-0 flex-col gap-3 p-2">
      <section className="surface-group flex min-w-0 flex-col gap-1.5 px-2.5 py-2">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h4 className="type-label truncate">{i18n.text(messages.currentSession)}</h4>
          <div className="flex shrink-0 items-center gap-1.5">
            {current.keepAwake && <span className="type-caption inline-flex items-center gap-1 text-muted-foreground">
              <Flame className="size-3" aria-hidden="true" />
              {i18n.text(messages.keepAwake)}
            </span>}
            {current.completed && <span className="type-caption inline-flex items-center gap-1 text-muted-foreground">
              <CheckCircle2 className="size-3" aria-hidden="true" />
              {i18n.text(messages.completed)}
            </span>}
          </div>
        </div>
        <p className="type-body truncate font-medium select-text" translate="no">{current.title}</p>
        <div className="type-caption flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground tabular-nums">
          <span className="inline-flex min-w-0 items-center gap-1">
            <Folder className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{current.folderName ?? i18n.text(messages.noFolder)}</span>
          </span>
          <span>·</span>
          <span>{i18n.formatMessage(messages.resourcesCount, { count: current.resourceCount })}</span>
          <span>·</span>
          <span>{i18n.formatMessage(messages.recordsCount, { timeline: current.timelineCount, total: current.totalCount })}</span>
          {current.branchCount > 1 && <>
            <span>·</span>
            <span>{i18n.formatMessage(messages.branchesCount, { count: current.branchCount })}</span>
          </>}
          {current.rewound && <>
            <span>·</span>
            <span>{i18n.text(messages.rewound)}</span>
          </>}
        </div>
      </section>

      <dl className="grid grid-cols-3 gap-1.5">
        <Metric label={i18n.text(messages.active)} value={i18n.formatNumber(counts.active)} />
        <Metric label={i18n.text(messages.sleeping)} value={i18n.formatNumber(counts.sleeping)} />
        <Metric label={i18n.text(messages.archived)} value={i18n.formatNumber(counts.archived)} />
      </dl>
    </div>
  </ScrollArea>;
}

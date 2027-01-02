import { useState, useSyncExternalStore } from "react";
import { RefreshCw, Folder, CheckCircle2, Flame } from "lucide-react";
import { toast } from "sonner";
import { CardHeader, useI18n, useRendererCalls, useRendererResource } from "@asterism-app/sdk/renderer";
import { ScrollArea, IconButton, failureDisplay, cn } from "@asterism-app/sdk/ui";
import { RefreshSessionManager, type SessionManagerCardData } from "./contract";
import { sessionManagerMessages as messages } from "../messages/sessions";
import shared from "../shared/shared.module.css";
import styles from "./sessions.module.css";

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
  const { ref } = useRendererResource();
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
  return <div className={cn("surface-group", styles.metric)}>
    <dt className={cn("type-label", shared.truncate)}>{label}</dt>
    <dd className={cn("type-body", styles.metricValue)}>{value}</dd>
  </div>;
}

export function SessionManagerHeader({ data: initial }: { data: SessionManagerCardData }) {
  const i18n = useI18n();
  const calls = useRendererCalls();
  const { ref } = useRendererResource();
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
      <RefreshCw size={14} className={refreshing ? shared.spin : undefined} />
    </IconButton>}
  />;
}

export function SessionManagerCard({ data: initial }: { data: SessionManagerCardData }) {
  const i18n = useI18n();
  const data = useLiveCardData(initial);
  const { current, counts } = data;

  return <ScrollArea className={cn("nodrag nopan", styles.cardScroll)}>
    <div className={styles.cardBody}>
      <section className={cn("surface-group", styles.currentSection)}>
        <div className={styles.sectionHeader}>
          <h4 className={cn("type-label", shared.truncate)}>{i18n.text(messages.currentSession)}</h4>
          <div className={styles.statusBadges}>
            {current.keepAwake && <span className={cn("type-caption", styles.statusBadge)}>
              <Flame size={12} aria-hidden="true" />
              {i18n.text(messages.keepAwake)}
            </span>}
            {current.completed && <span className={cn("type-caption", styles.statusBadge)}>
              <CheckCircle2 size={12} aria-hidden="true" />
              {i18n.text(messages.completed)}
            </span>}
          </div>
        </div>
        <p className={cn("type-body", styles.sessionTitle)} translate="no">{current.title}</p>
        <div className={cn("type-caption", styles.metaRow)}>
          <span className={styles.folderTag}>
            <Folder size={12} className={shared.shrink} aria-hidden="true" />
            <span className={shared.truncate}>{current.folderName ?? i18n.text(messages.noFolder)}</span>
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

      <dl className={styles.metricsGrid}>
        <Metric label={i18n.text(messages.active)} value={i18n.formatNumber(counts.active)} />
        <Metric label={i18n.text(messages.sleeping)} value={i18n.formatNumber(counts.sleeping)} />
        <Metric label={i18n.text(messages.archived)} value={i18n.formatNumber(counts.archived)} />
      </dl>
    </div>
  </ScrollArea>;
}

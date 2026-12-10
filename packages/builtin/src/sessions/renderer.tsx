import { Archive, ArchiveRestore, Eye, FileJson, History, Layers, List, Search, SlidersHorizontal } from "lucide-react";
import { cardRenderer, creationEntry, toolRenderer, useI18n, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import type { Json } from "@asterism-app/sdk/contracts";
import { ToolHeader, ToolScrollArea, useToolResourceSubject, JsonView, cn } from "@asterism-app/sdk/ui";
import { settledBodyViews } from "../shared/tool-views";
import { sessionManagerCard as appearance } from "../shared/card-appearance";
import { sessionManagerMessages as messages } from "../messages/sessions";
import shared from "../shared/shared.module.css";
import {
  CreateSessionManager, SessionArchive, SessionArchiveResult, SessionHistory, SessionHistoryResult,
  SessionInspect, SessionInspectResult, SessionList, SessionListResult, SessionManager, SessionManagerView,
  SessionReadRecords, SessionReadRecordsResult, SessionRestore, SessionRestoreResult,
  SessionSearch, SessionSearchResult, SessionSetState, SessionStateResult,
} from "./contract";
import { SessionManagerCard, SessionManagerHeader } from "./SessionManagerCard";
import styles from "./sessions.module.css";

const stringField = (value: Json | undefined, key: string) =>
  value && typeof value === "object" && !Array.isArray(value) && typeof value[key] === "string" ? value[key] : undefined;

function ListHeader({ args, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionListResult.schema.safeParse(result.data) : null;
  return <ToolHeader
    label={i18n.text(messages.toolList)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={stringField(args, "query")}
    meta={parsed?.success ? i18n.formatMessage(messages.sessionCount, { count: parsed.data.sessions.length }) : undefined}
  />;
}

function ListBody({ result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionListResult.schema.safeParse(result.data) : null;
  if (!parsed?.success) return null;
  const { sessions, folders, currentSessionId } = parsed.data;
  if (!sessions.length) return <p className="type-caption">{i18n.text(messages.noSessions)}</p>;
  const folderNames = new Map(folders.map(folder => [folder.id, folder.name]));
  return <ToolScrollArea>
    <ol className={styles.sessionList}>
      {sessions.map(session => <li key={session.id} className={styles.listItem}>
        <div className={styles.sectionHeader}>
          <span className={cn("type-label", styles.itemTitle)} translate="no">
            {session.title}{session.id === currentSessionId ? ` (${i18n.text(messages.currentSession)})` : ""}
          </span>
          <span className={cn("type-caption", shared.shrink)}>{i18n.text(messages[session.lifecycle])}</span>
        </div>
        <p className={cn("type-caption", styles.metaLine)}>
          {[
            session.folderId ? folderNames.get(session.folderId) : null,
            session.keepAwake ? i18n.text(messages.keepAwake) : null,
            session.completed ? i18n.text(messages.completed) : null,
            session.id,
          ].filter(Boolean).join(" · ")}
        </p>
      </li>)}
    </ol>
  </ToolScrollArea>;
}

function InspectHeader({ target, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionInspectResult.schema.safeParse(result.data) : null;
  return <ToolHeader
    label={i18n.text(messages.toolInspect)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={parsed?.success ? parsed.data.session.title : stringField(target, "sessionId")}
    meta={parsed?.success ? i18n.text(messages[parsed.data.session.lifecycle]) : undefined}
  />;
}

function InspectBody({ result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionInspectResult.schema.safeParse(result.data) : null;
  if (!parsed?.success) return null;
  const { session, folderName } = parsed.data;
  return <div className={styles.toolBody}>
    <p className={cn("type-caption", shared.tabular)}>
      {[
        folderName ?? i18n.text(messages.noFolder),
        i18n.formatMessage(messages.resourcesCount, { count: session.resources.length }),
        i18n.formatMessage(messages.recordsCount, { timeline: session.timelineCount, total: session.totalCount }),
        session.branchCount > 1 ? i18n.formatMessage(messages.branchesCount, { count: session.branchCount }) : null,
      ].filter(Boolean).join(" · ")}
    </p>
    {session.resources.length > 0 && <ToolScrollArea>
      <ul className={shared.stackXs}>
        {session.resources.map(resource => <li key={resource.id} className={cn("type-caption", styles.sectionHeader)}>
          <span className={styles.itemTitle} translate="no">{resource.title}</span>
          <span className={cn(shared.shrinkMuted, shared.mono)}>{resource.kind}</span>
        </li>)}
      </ul>
    </ToolScrollArea>}
  </div>;
}

function HistoryHeader({ target, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionHistoryResult.schema.safeParse(result.data) : null;
  return <ToolHeader
    label={i18n.text(messages.toolHistory)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={stringField(target, "sessionId")}
    meta={parsed?.success ? i18n.formatMessage(messages.recordCount, { count: parsed.data.items.length }) : undefined}
  />;
}

function HistoryBody({ result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionHistoryResult.schema.safeParse(result.data) : null;
  if (!parsed?.success) return null;
  if (!parsed.data.items.length) return <p className="type-caption">{i18n.text(messages.noRecords)}</p>;
  return <ToolScrollArea>
    <ol className={styles.compactListSelectable}>
      {parsed.data.items.map(item => <li key={item.id} className={cn("type-caption", styles.historyRow)}>
        <span className={cn(shared.shrinkMuted, shared.mono)}>#{item.sequence}</span>
        <span className={shared.shrinkMuted}>{item.level}</span>
        <span className={styles.historyContract}>{item.contract.id}</span>
        {item.sourceTitle && <span className={styles.historySource} translate="no">{item.sourceTitle}</span>}
      </li>)}
    </ol>
  </ToolScrollArea>;
}

function ReadRecordsHeader({ target, args, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionReadRecordsResult.schema.safeParse(result.data) : null;
  const fieldPath = stringField(args, "fieldPath");
  return <ToolHeader
    label={i18n.text(messages.toolReadRecords)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={fieldPath ?? stringField(target, "sessionId")}
    meta={parsed?.success
      ? parsed.data.mode === "records"
        ? i18n.formatMessage(messages.recordCount, { count: parsed.data.records.length })
        : i18n.formatMessage(messages.fieldSlice, { shown: parsed.data.slice.text.length, total: parsed.data.slice.totalLength })
      : undefined}
  />;
}

function ReadRecordsBody({ result }: ToolRenderProps) {
  const parsed = result?.data ? SessionReadRecordsResult.schema.safeParse(result.data) : null;
  if (!parsed?.success) return null;
  if (parsed.data.mode === "field") {
    const { slice } = parsed.data;
    return <ToolScrollArea>
      <pre className={cn("type-caption", styles.fieldSlice)}>{slice.text}</pre>
    </ToolScrollArea>;
  }
  return <ToolScrollArea>
    <div className={styles.toolBody}>
      {parsed.data.records.map(record => <div key={record.id} className={shared.stackXs}>
        <p className={cn("type-caption", shared.mono)}>#{record.sequence} · {record.contract.id} · {record.id}</p>
        <JsonView value={record.data} />
      </div>)}
    </div>
  </ToolScrollArea>;
}

function SearchHeader({ args, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionSearchResult.schema.safeParse(result.data) : null;
  return <ToolHeader
    label={i18n.text(messages.toolSearch)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={stringField(args, "query")}
    meta={parsed?.success
      ? i18n.formatMessage(messages.matchCount, { count: parsed.data.matches.length, truncated: String(parsed.data.truncated) })
      : undefined}
  />;
}

function SearchBody({ result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionSearchResult.schema.safeParse(result.data) : null;
  if (!parsed?.success) return null;
  if (!parsed.data.matches.length) return <p className="type-caption">{i18n.text(messages.noMatches)}</p>;
  return <ToolScrollArea>
    <ol className={styles.toolBody}>
      {parsed.data.matches.map((match, index) => <li key={`${match.sessionId}/${match.recordId}/${match.jsonPath}/${index}`} className={styles.listItem}>
        <div className={styles.sectionHeader}>
          <span className={cn("type-label", styles.itemTitle)} translate="no">{match.sessionTitle}</span>
          <span className={cn("type-caption", shared.shrink, shared.mono)}>#{match.sequence} · {match.jsonPath}</span>
        </div>
        <p className={cn("type-caption", styles.matchSnippet)}>{match.snippet}</p>
      </li>)}
    </ol>
  </ToolScrollArea>;
}

function SetStateHeader({ target, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionStateResult.schema.safeParse(result.data) : null;
  return <ToolHeader
    label={i18n.text(messages.toolSetState)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={parsed?.success ? parsed.data.session.title : stringField(target, "sessionId")}
    meta={parsed?.success ? i18n.text(messages.stateUpdated) : undefined}
  />;
}

function ArchiveHeader({ target, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionArchiveResult.schema.safeParse(result.data) : null;
  return <ToolHeader
    label={i18n.text(messages.toolArchive)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={parsed?.success && parsed.data.archived ? parsed.data.session.title : stringField(target, "sessionId")}
    meta={parsed?.success
      ? parsed.data.archived ? i18n.text(messages.archivedDone) : i18n.text(messages.archiveBlocked)
      : undefined}
  />;
}

function ArchiveBody({ result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionArchiveResult.schema.safeParse(result.data) : null;
  if (!parsed?.success || parsed.data.archived) return null;
  if (parsed.data.warnings.length === 0) {
    return <p className="type-caption">{i18n.text(messages.archiveBusy)}</p>;
  }
  return <div className={styles.compactListSelectable}>
    {parsed.data.warnings.map(item => <p key={item.objectId} className="type-caption">
      <span className={styles.warningTitle} translate="no">{item.title}</span>: {i18n.text(item.warning)}
    </p>)}
  </div>;
}

function RestoreHeader({ target, invocation, result }: ToolRenderProps) {
  const i18n = useI18n();
  const parsed = result?.data ? SessionRestoreResult.schema.safeParse(result.data) : null;
  return <ToolHeader
    label={i18n.text(messages.toolRestore)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={parsed?.success ? parsed.data.session.title : stringField(target, "sessionId")}
    meta={parsed?.success ? i18n.text(messages.restoredDone) : undefined}
  />;
}

const headerOnly = (headerRenderer: (props: ToolRenderProps) => React.ReactNode) => ({
  input: { headerRenderer },
  execution: { headerRenderer, bodyRenderer: null },
  result: { headerRenderer, bodyRenderer: null },
});

export default {
  resources: [{ kind: SessionManager.kind, label: messages.title, icon: <Layers size={16} />, card: appearance }],
  cards: [cardRenderer(SessionManagerView, { ...appearance, Body: SessionManagerCard, Header: SessionManagerHeader })],
  creations: [creationEntry(CreateSessionManager, {
    id: "asterism.builtin/session-manager.open",
    label: messages.title,
    icon: <Layers size={16} />,
    group: "resources",
    triggers: { menu: { initialInput: {} } },
  })],
  tools: [
    toolRenderer(SessionList, { label: messages.toolList, icon: <List size={14} />, ...settledBodyViews(ListHeader, ListBody) }),
    toolRenderer(SessionInspect, { label: messages.toolInspect, icon: <Eye size={14} />, ...settledBodyViews(InspectHeader, InspectBody) }),
    toolRenderer(SessionHistory, { label: messages.toolHistory, icon: <History size={14} />, ...settledBodyViews(HistoryHeader, HistoryBody) }),
    toolRenderer(SessionReadRecords, { label: messages.toolReadRecords, icon: <FileJson size={14} />, ...settledBodyViews(ReadRecordsHeader, ReadRecordsBody) }),
    toolRenderer(SessionSearch, { label: messages.toolSearch, icon: <Search size={14} />, ...settledBodyViews(SearchHeader, SearchBody) }),
    toolRenderer(SessionSetState, { label: messages.toolSetState, icon: <SlidersHorizontal size={14} />, ...headerOnly(SetStateHeader) }),
    toolRenderer(SessionArchive, { label: messages.toolArchive, icon: <Archive size={14} />, ...settledBodyViews(ArchiveHeader, ArchiveBody) }),
    toolRenderer(SessionRestore, { label: messages.toolRestore, icon: <ArchiveRestore size={14} />, ...headerOnly(RestoreHeader) }),
  ],
} satisfies RendererModule;

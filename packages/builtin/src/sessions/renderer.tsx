import { Archive, ArchiveRestore, Eye, FileJson, History, Layers, List, Search, SlidersHorizontal } from "lucide-react";
import { cardRenderer, creationEntry, toolRenderer, useI18n, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import type { Json } from "@asterism-app/sdk/contracts";
import { ToolHeader } from "@asterism-app/ui/tool-header";
import { ToolScrollArea, useToolResourceSubject } from "@asterism-app/ui/tool-content";
import { JsonView } from "@asterism-app/ui/json-view";
import { settledBodyViews } from "../shared/tool-views";
import { sessionManagerCard as appearance } from "../shared/card-appearance";
import { sessionManagerMessages as messages } from "../messages/sessions";
import {
  CreateSessionManager, SessionArchive, SessionArchiveResult, SessionHistory, SessionHistoryResult,
  SessionInspect, SessionInspectResult, SessionList, SessionListResult, SessionManager, SessionManagerView,
  SessionReadRecords, SessionReadRecordsResult, SessionRestore, SessionRestoreResult,
  SessionSearch, SessionSearchResult, SessionSetState, SessionStateResult,
} from "./contract";
import { SessionManagerCard, SessionManagerHeader } from "./SessionManagerCard";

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
  if (!sessions.length) return <p className="type-caption text-muted-foreground">{i18n.text(messages.noSessions)}</p>;
  const folderNames = new Map(folders.map(folder => [folder.id, folder.name]));
  return <ToolScrollArea>
    <ol className="flex flex-col gap-1.5 select-text">
      {sessions.map(session => <li key={session.id} className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="type-label truncate text-foreground" translate="no">
            {session.title}{session.id === currentSessionId ? ` (${i18n.text(messages.currentSession)})` : ""}
          </span>
          <span className="type-caption shrink-0 text-muted-foreground">{i18n.text(messages[session.lifecycle])}</span>
        </div>
        <p className="type-caption truncate text-muted-foreground tabular-nums">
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
  return <div className="flex flex-col gap-2 select-text">
    <p className="type-caption text-muted-foreground tabular-nums">
      {[
        folderName ?? i18n.text(messages.noFolder),
        i18n.formatMessage(messages.resourcesCount, { count: session.resources.length }),
        i18n.formatMessage(messages.recordsCount, { timeline: session.timelineCount, total: session.totalCount }),
        session.branchCount > 1 ? i18n.formatMessage(messages.branchesCount, { count: session.branchCount }) : null,
      ].filter(Boolean).join(" · ")}
    </p>
    {session.resources.length > 0 && <ToolScrollArea>
      <ul className="flex flex-col gap-1">
        {session.resources.map(resource => <li key={resource.id} className="type-caption flex min-w-0 items-center justify-between gap-2">
          <span className="truncate text-foreground" translate="no">{resource.title}</span>
          <span className="shrink-0 font-mono text-muted-foreground">{resource.kind}</span>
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
  if (!parsed.data.items.length) return <p className="type-caption text-muted-foreground">{i18n.text(messages.noRecords)}</p>;
  return <ToolScrollArea>
    <ol className="flex flex-col gap-1 select-text">
      {parsed.data.items.map(item => <li key={item.id} className="type-caption flex min-w-0 items-center gap-2 tabular-nums">
        <span className="shrink-0 font-mono text-muted-foreground">#{item.sequence}</span>
        <span className="shrink-0 text-muted-foreground">{item.level}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-foreground">{item.contract.id}</span>
        {item.sourceTitle && <span className="shrink-0 truncate text-muted-foreground" translate="no">{item.sourceTitle}</span>}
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
      <pre className="type-caption whitespace-pre-wrap break-words font-mono select-text">{slice.text}</pre>
    </ToolScrollArea>;
  }
  return <ToolScrollArea>
    <div className="flex flex-col gap-2 select-text">
      {parsed.data.records.map(record => <div key={record.id} className="flex flex-col gap-1">
        <p className="type-caption font-mono text-muted-foreground">#{record.sequence} · {record.contract.id} · {record.id}</p>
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
  if (!parsed.data.matches.length) return <p className="type-caption text-muted-foreground">{i18n.text(messages.noMatches)}</p>;
  return <ToolScrollArea>
    <ol className="flex flex-col gap-2 select-text">
      {parsed.data.matches.map((match, index) => <li key={`${match.sessionId}/${match.recordId}/${match.jsonPath}/${index}`} className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="type-label truncate text-foreground" translate="no">{match.sessionTitle}</span>
          <span className="type-caption shrink-0 font-mono text-muted-foreground">#{match.sequence} · {match.jsonPath}</span>
        </div>
        <p className="type-caption line-clamp-2 text-muted-foreground">{match.snippet}</p>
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
    return <p className="type-caption text-muted-foreground">{i18n.text(messages.archiveBusy)}</p>;
  }
  return <div className="flex flex-col gap-1 select-text">
    {parsed.data.warnings.map(item => <p key={item.objectId} className="type-caption text-muted-foreground">
      <span className="font-medium text-foreground" translate="no">{item.title}</span>: {i18n.text(item.warning)}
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
  resources: [{ kind: SessionManager.kind, label: messages.title, icon: <Layers className="size-4" />, card: appearance }],
  cards: [cardRenderer(SessionManagerView, { ...appearance, Body: SessionManagerCard, Header: SessionManagerHeader })],
  creations: [creationEntry(CreateSessionManager, {
    id: "asterism.builtin/session-manager.open",
    label: messages.title,
    icon: <Layers className="size-4" />,
    group: "resources",
    triggers: { menu: { initialInput: {} } },
  })],
  tools: [
    toolRenderer(SessionList, { label: messages.toolList, icon: <List className="size-3.5" />, ...settledBodyViews(ListHeader, ListBody) }),
    toolRenderer(SessionInspect, { label: messages.toolInspect, icon: <Eye className="size-3.5" />, ...settledBodyViews(InspectHeader, InspectBody) }),
    toolRenderer(SessionHistory, { label: messages.toolHistory, icon: <History className="size-3.5" />, ...settledBodyViews(HistoryHeader, HistoryBody) }),
    toolRenderer(SessionReadRecords, { label: messages.toolReadRecords, icon: <FileJson className="size-3.5" />, ...settledBodyViews(ReadRecordsHeader, ReadRecordsBody) }),
    toolRenderer(SessionSearch, { label: messages.toolSearch, icon: <Search className="size-3.5" />, ...settledBodyViews(SearchHeader, SearchBody) }),
    toolRenderer(SessionSetState, { label: messages.toolSetState, icon: <SlidersHorizontal className="size-3.5" />, ...headerOnly(SetStateHeader) }),
    toolRenderer(SessionArchive, { label: messages.toolArchive, icon: <Archive className="size-3.5" />, ...settledBodyViews(ArchiveHeader, ArchiveBody) }),
    toolRenderer(SessionRestore, { label: messages.toolRestore, icon: <ArchiveRestore className="size-3.5" />, ...headerOnly(RestoreHeader) }),
  ],
} satisfies RendererModule;

import { z } from "zod";
import {
  defineRecord, resolveRecordPreview,
  ResourceAttached, ResourceCreated, ResourceDetached, ResourceRemoved, ResourceRenamed, SessionTitleAssigned,
  type RecordContract, type RecordPreviewPriority,
} from "@asterism-app/sdk/contracts";
import {
  PluginApiError,
  type InteractionHandle, type InteractionScope,
  type SessionArchiveResult, type SessionArchiveWarning, type SessionDetails,
  type SessionHistoryPage, type SessionHistoryQuery, type SessionHistorySearchMatch,
  type SessionHistorySearchQuery, type SessionHistorySearchResult,
  type SessionListFilter, type SessionProgressSnapshot, type SessionProgressWatch,
  type SessionRecordDetail, type SessionRecordSummary, type SessionServices,
  type SessionSummary, type WorkspaceFolder,
} from "@asterism-app/sdk/runtime";
import type { SessionNode, SessionNodeInfo } from "../shared/session.ts";
import { SessionError, type SessionTree, type StoredSessionCatalogEntry } from "../session/tree.ts";
import type { FolderStore } from "../session/folders.ts";
import { createSearchMatcher, searchRecordData } from "../session/inspection.ts";
import { toRecord, toRecordInfo } from "../plugins/records.ts";

const ObjectAdded = defineRecord("object_added", { preview: "omit", schema: z.object({ id: z.string() }) });

const hostRecordContracts = new Map<string, RecordContract>(
  [SessionTitleAssigned, ResourceCreated, ResourceRenamed, ResourceRemoved, ResourceAttached, ResourceDetached, ObjectAdded]
    .map(contract => [contract.id, contract]),
);

const MAX_LIST_LIMIT = 200;
const DEFAULT_HISTORY_LIMIT = 50;
const MAX_HISTORY_LIMIT = 200;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 100;
const MAX_READ_RECORDS = 20;
const SEARCH_READ_BATCH = 64;
const DEFAULT_SEARCH_LEVELS: readonly RecordPreviewPriority[] = ["primary"];

export interface SessionManagementDeps {
  readonly tree: SessionTree;
  readonly folders: FolderStore;
  recordContract(id: string): RecordContract | undefined;
  isBusy(sessionId: string): boolean;
  isWatching(sessionId: string): boolean;
  disposalWarnings(sessionId: string): readonly SessionArchiveWarning[];
  openSession(sessionId: string): void;
  archiveSession(sessionId: string): Promise<void>;
  restoreSession(sessionId: string): void;
  stateChanged(sessionId: string, options?: { readonly refreshSleep?: boolean }): void;
  watchProgress(
    sessionId: string,
    listener: (progress: SessionProgressSnapshot) => void,
    options?: { readonly signal?: AbortSignal },
  ): SessionProgressWatch;
  registerInteraction(scope: InteractionScope, options?: { readonly signal?: AbortSignal }): InteractionHandle;
  isInteractive(sessionId: string): boolean;
  checkOpen(): void;
}

function mapSessionError(error: unknown): never {
  if (error instanceof PluginApiError) throw error;
  if (error instanceof SessionError) {
    throw new PluginApiError(
      error.code === "conflict" || error.code === "not_found" ? error.code
        : error.code === "invalid_request" ? "invalid_argument" : "unavailable",
      error.message,
      ["conflict", "not_found", "invalid_request", "unavailable"].includes(error.code) ? undefined : error.code,
      error.display,
    );
  }
  throw error;
}

function parsePositiveLimit(limit: number | undefined, fallback: number | null, max: number): number | null {
  if (limit === undefined) return fallback;
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new PluginApiError("invalid_argument", "Limit must be a positive number.");
  }
  return Math.max(1, Math.min(Math.floor(limit), max));
}

export function createSessionManagement(deps: SessionManagementDeps): Omit<SessionServices, "create"> {
  const contractOf = (id: string): RecordContract | undefined =>
    hostRecordContracts.get(id) ?? deps.recordContract(id);

  const staticLevelOf = (contractId: string): RecordPreviewPriority | null => {
    const preview = contractOf(contractId)?.preview;
    if (preview === undefined) return "detail";
    return typeof preview === "string" ? preview : null;
  };

  const levelOf = (info: SessionNodeInfo, node?: SessionNode): RecordPreviewPriority => {
    const fixed = staticLevelOf(info.contract);
    if (fixed !== null) return fixed;
    if (!node) return "detail";
    return resolveRecordPreview(contractOf(info.contract), toRecord(node, info.sequence));
  };

  const toSummary = (entry: StoredSessionCatalogEntry): SessionSummary => {
    const active = entry.lifecycle === "active";
    return {
      ...entry,
      busy: active ? deps.isBusy(entry.id) : false,
      watching: active ? deps.isWatching(entry.id) : false,
    };
  };

  const summaryOf = (sessionId: string): SessionSummary => {
    try { return toSummary(deps.tree.catalogEntry(sessionId)); }
    catch (error) { mapSessionError(error); }
  };

  const resolveLevelsForInfos = (sessionId: string, infos: readonly SessionNodeInfo[]): Map<string, RecordPreviewPriority> => {
    const levels = new Map<string, RecordPreviewPriority>();
    const dynamic: SessionNodeInfo[] = [];
    for (const info of infos) {
      const fixed = staticLevelOf(info.contract);
      if (fixed !== null) levels.set(info.id, fixed);
      else dynamic.push(info);
    }
    if (dynamic.length > 0) {
      const nodes = deps.tree.readStoredNodes(sessionId, dynamic.map(item => item.id));
      for (const info of dynamic) levels.set(info.id, levelOf(info, nodes.get(info.id)));
    }
    return levels;
  };

  const sourceTitleOf = (info: SessionNodeInfo, titles: Readonly<Record<string, string>>): string | null =>
    info.source?.resource ? (titles[info.source.resource.id] ?? null) : null;

  const toRecordSummary = (info: SessionNodeInfo, level: RecordPreviewPriority, titles: Readonly<Record<string, string>>): SessionRecordSummary => ({
    ...toRecordInfo(info),
    level,
    sourceTitle: sourceTitleOf(info, titles),
  });

  const requireNonArchived = (sessionId: string): StoredSessionCatalogEntry => {
    let entry: StoredSessionCatalogEntry;
    try { entry = deps.tree.catalogEntry(sessionId); }
    catch (error) { mapSessionError(error); }
    if (entry.lifecycle === "archived") {
      throw new PluginApiError("conflict", "Archived sessions must be restored before modifying state.");
    }
    return entry;
  };

  return {
    folders(): readonly WorkspaceFolder[] {
      deps.checkOpen();
      return deps.folders.list().map(folder => ({ ...folder }));
    },

    list(filter?: SessionListFilter): readonly SessionSummary[] {
      deps.checkOpen();
      const lifecycles = filter?.lifecycles !== undefined ? new Set(filter.lifecycles) : null;
      const needle = filter?.query?.trim().toLowerCase() ?? "";
      const limit = parsePositiveLimit(filter?.limit, null, MAX_LIST_LIMIT);
      const all = deps.tree.catalogAll();
      const results: SessionSummary[] = [];
      for (const entry of all) {
        if (lifecycles && !lifecycles.has(entry.lifecycle)) continue;
        if (filter?.folderId !== undefined && entry.folderId !== filter.folderId) continue;
        if (filter?.completed !== undefined && entry.completed !== filter.completed) continue;
        if (filter?.keepAwake !== undefined && entry.keepAwake !== filter.keepAwake) continue;
        if (needle && !entry.title.toLowerCase().includes(needle)) continue;
        results.push(toSummary(entry));
        if (limit !== null && results.length >= limit) break;
      }
      return results;
    },

    inspect(sessionId: string): SessionDetails {
      deps.checkOpen();
      try {
        const summary = toSummary(deps.tree.catalogEntry(sessionId));
        const stored = deps.tree.inspectStored(sessionId);
        return {
          ...summary,
          cursor: stored.cursor,
          timelineCount: stored.timeline.length,
          totalCount: stored.all.length,
          branchCount: stored.branchCount,
          rewound: stored.rewound,
          resources: stored.resources,
          links: stored.links,
          contracts: stored.contracts,
        };
      } catch (error) {
        mapSessionError(error);
      }
    },

    history(sessionId: string, query: SessionHistoryQuery): SessionHistoryPage {
      deps.checkOpen();
      try {
        const stored = deps.tree.inspectStored(sessionId);
        const scoped = query.scope === "timeline" ? stored.timeline : stored.all;
        let start = 0;
        let end = scoped.length;
        if (query.from !== undefined) {
          start = scoped.findIndex(item => item.id === query.from);
          if (start < 0) throw new PluginApiError("invalid_argument", "The 'from' record is outside the selected scope.");
        }
        if (query.before !== undefined) {
          end = scoped.findIndex(item => item.id === query.before);
          if (end < 0) throw new PluginApiError("invalid_argument", "The 'before' record is outside the selected scope.");
        }
        if (start > end) throw new PluginApiError("invalid_argument", "The 'from' record must not come after 'before'.");
        const contractFilter = query.contracts !== undefined ? new Set(query.contracts) : null;
        const levelFilter = query.levels !== undefined ? new Set(query.levels) : null;
        let candidates = scoped.slice(start, end);
        if (contractFilter) candidates = candidates.filter(item => contractFilter.has(item.contract));
        if (query.source !== undefined) {
          candidates = candidates.filter(item =>
            query.source === null ? item.source?.resource == null : item.source?.resource?.id === query.source);
        }
        // Filter out statically excluded levels before reading dynamic records.
        if (levelFilter) {
          candidates = candidates.filter(item => {
            const fixed = staticLevelOf(item.contract);
            return fixed === null || levelFilter.has(fixed);
          });
        }
        const levels = resolveLevelsForInfos(sessionId, candidates);
        const matched = levelFilter
          ? candidates.filter(item => levelFilter.has(levels.get(item.id) ?? "detail"))
          : candidates;
        const limit = parsePositiveLimit(query.limit, DEFAULT_HISTORY_LIMIT, MAX_HISTORY_LIMIT)!;
        const edge = query.edge ?? "last";
        const selected = matched.length <= limit
          ? matched
          : edge === "first" ? matched.slice(0, limit) : matched.slice(-limit);
        return {
          sessionId,
          cursor: stored.cursor,
          items: selected.map(info => toRecordSummary(info, levels.get(info.id) ?? "detail", stored.resourceTitles)),
          totalMatched: matched.length,
          truncated: matched.length > selected.length,
        };
      } catch (error) {
        mapSessionError(error);
      }
    },

    readRecords(sessionId: string, ids: readonly string[]): readonly SessionRecordDetail[] {
      deps.checkOpen();
      if (ids.length === 0) throw new PluginApiError("invalid_argument", "At least one record ID is required.");
      if (ids.length > MAX_READ_RECORDS) throw new PluginApiError("invalid_argument", `At most ${MAX_READ_RECORDS} records may be read at once.`);
      try {
        const stored = deps.tree.inspectStored(sessionId);
        const byId = new Map(stored.all.map(info => [info.id, info]));
        const uniqueIds = [...new Set(ids)];
        for (const id of uniqueIds) {
          if (!byId.has(id)) throw new PluginApiError("not_found", `Session record not found: ${id}`);
        }
        const nodes = deps.tree.readStoredNodes(sessionId, uniqueIds);
        return uniqueIds.map(id => {
          const info = byId.get(id)!;
          const node = nodes.get(id)!;
          const level = levelOf(info, node);
          return {
            ...toRecordSummary(info, level, stored.resourceTitles),
            context: node.model === null ? null : { text: node.model, recipient: node.recipient },
            data: structuredClone(node.data),
          };
        });
      } catch (error) {
        mapSessionError(error);
      }
    },

    search(query: SessionHistorySearchQuery): SessionHistorySearchResult {
      deps.checkOpen();
      let matcher;
      try { matcher = createSearchMatcher(query.query, { caseSensitive: query.caseSensitive, regex: query.regex }); }
      catch (error) { throw new PluginApiError("invalid_argument", error instanceof Error ? error.message : String(error)); }
      const limit = parsePositiveLimit(query.limit, DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT)!;
      const scope = query.scope ?? "timeline";
      const levels = new Set(query.levels !== undefined ? query.levels : DEFAULT_SEARCH_LEVELS);
      const contractFilter = query.contracts !== undefined ? new Set(query.contracts) : null;
      const lifecycleFilter = query.lifecycles !== undefined ? new Set(query.lifecycles) : null;

      let sessions: StoredSessionCatalogEntry[];
      try {
        if (query.sessionIds !== undefined) {
          sessions = [...new Set(query.sessionIds)].map(id => deps.tree.catalogEntry(id));
        } else {
          sessions = deps.tree.catalogAll();
        }
      } catch (error) {
        mapSessionError(error);
      }

      sessions = sessions
        .filter(session => {
          if (lifecycleFilter && !lifecycleFilter.has(session.lifecycle)) return false;
          if (query.folderId !== undefined && session.folderId !== query.folderId) return false;
          return true;
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

      const matches: SessionHistorySearchMatch[] = [];
      let sessionsSearched = 0;
      let recordsScanned = 0;
      let truncated = false;

      try {
        for (const session of sessions) {
          if (truncated) break;
          sessionsSearched++;
          const stored = deps.tree.inspectStored(session.id);
          const scoped = scope === "timeline" ? stored.timeline : stored.all;
          const candidates = scoped.filter(info => {
            if (contractFilter && !contractFilter.has(info.contract)) return false;
            if (query.source !== undefined) {
              const matchesSource = query.source === null ? info.source?.resource == null : info.source?.resource?.id === query.source;
              if (!matchesSource) return false;
            }
            const fixed = staticLevelOf(info.contract);
            return fixed === null || levels.has(fixed);
          });
          if (!candidates.length) continue;
          // Scan newest records first within each session in bounded batches so early-stop avoids loading full history.
          const ordered = [...candidates].reverse();
          for (let offset = 0; offset < ordered.length && !truncated; offset += SEARCH_READ_BATCH) {
            const batch = ordered.slice(offset, offset + SEARCH_READ_BATCH);
            const nodes = deps.tree.readStoredNodes(session.id, batch.map(item => item.id));
            for (const info of batch) {
              const node = nodes.get(info.id);
              if (!node) continue;
              const level = levelOf(info, node);
              if (!levels.has(level)) continue;
              recordsScanned++;
              const hits = searchRecordData(node.data, matcher, { maxMatchesPerRecord: 2 });
              for (const hit of hits) {
                if (matches.length >= limit) {
                  truncated = true;
                  break;
                }
                matches.push({
                  sessionId: session.id,
                  sessionTitle: session.title,
                  lifecycle: session.lifecycle,
                  recordId: info.id,
                  sequence: info.sequence,
                  createdAt: info.createdAt,
                  contract: { id: info.contract },
                  level,
                  source: structuredClone(info.source),
                  sourceTitle: sourceTitleOf(info, stored.resourceTitles),
                  jsonPath: hit.jsonPath,
                  snippet: hit.snippet,
                });
              }
              if (truncated) break;
            }
          }
        }
      } catch (error) {
        mapSessionError(error);
      }

      return { matches, sessionsSearched, recordsScanned, truncated };
    },

    setCompleted(sessionId: string, completed: boolean): SessionSummary {
      deps.checkOpen();
      requireNonArchived(sessionId);
      try { deps.tree.setCompleted(sessionId, completed); }
      catch (error) { mapSessionError(error); }
      deps.stateChanged(sessionId);
      return summaryOf(sessionId);
    },

    setKeepAwake(sessionId: string, keepAwake: boolean): SessionSummary {
      deps.checkOpen();
      requireNonArchived(sessionId);
      try { deps.tree.setKeepAwake(sessionId, keepAwake); }
      catch (error) { mapSessionError(error); }
      deps.stateChanged(sessionId, { refreshSleep: true });
      return summaryOf(sessionId);
    },

    moveToFolder(sessionId: string, folderId: string | null): SessionSummary {
      deps.checkOpen();
      requireNonArchived(sessionId);
      try { deps.folders.moveSession(sessionId, folderId); }
      catch (error) { mapSessionError(error); }
      deps.stateChanged(sessionId);
      return summaryOf(sessionId);
    },

    async archive(sessionId: string, options?: { readonly force?: boolean }): Promise<SessionArchiveResult> {
      deps.checkOpen();
      let entry: StoredSessionCatalogEntry;
      try { entry = deps.tree.catalogEntry(sessionId); }
      catch (error) { mapSessionError(error); }
      if (entry.lifecycle === "archived") {
        throw new PluginApiError("conflict", "Session is already archived.");
      }
      if (entry.lifecycle === "active" && !options?.force) {
        const warnings = deps.disposalWarnings(sessionId);
        const busy = deps.isBusy(sessionId);
        if (warnings.length > 0 || busy) {
          return {
            archived: false,
            warnings,
            busy,
            watching: deps.isWatching(sessionId),
          };
        }
      }
      try { await deps.archiveSession(sessionId); }
      catch (error) { mapSessionError(error); }
      return { archived: true, session: summaryOf(sessionId) };
    },

    open(sessionId: string): SessionSummary {
      deps.checkOpen();
      let entry: StoredSessionCatalogEntry;
      try { entry = deps.tree.catalogEntry(sessionId); }
      catch (error) { mapSessionError(error); }
      if (entry.lifecycle === "archived") {
        throw new PluginApiError("conflict", "Archived sessions must be restored before opening.");
      }
      try { deps.openSession(sessionId); }
      catch (error) { mapSessionError(error); }
      return summaryOf(sessionId);
    },

    restore(sessionId: string): SessionSummary {
      deps.checkOpen();
      let entry: StoredSessionCatalogEntry;
      try { entry = deps.tree.catalogEntry(sessionId); }
      catch (error) { mapSessionError(error); }
      if (entry.lifecycle !== "archived") {
        throw new PluginApiError("conflict", "Only archived sessions can be restored.");
      }
      try { deps.restoreSession(sessionId); }
      catch (error) { mapSessionError(error); }
      return summaryOf(sessionId);
    },

    watch(sessionId: string, listener: (progress: SessionProgressSnapshot) => void, options?: { readonly signal?: AbortSignal }): SessionProgressWatch {
      deps.checkOpen();
      try { return deps.watchProgress(sessionId, listener, options); }
      catch (error) { mapSessionError(error); }
    },

    registerInteraction(scope: InteractionScope, options?: { readonly signal?: AbortSignal }): InteractionHandle {
      deps.checkOpen();
      try { return deps.registerInteraction(scope, options); }
      catch (error) { mapSessionError(error); }
    },

    isInteractive(sessionId: string): boolean {
      deps.checkOpen();
      try { return deps.isInteractive(sessionId); }
      catch (error) { mapSessionError(error); }
    },
  };
}

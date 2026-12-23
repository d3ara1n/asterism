import {
  defineModule, implementCall, implementCreation, implementResource, implementTool, PluginApiError,
  type ObjectReader, type SessionServices, type WorkspaceFolder,
} from "@asterism-app/sdk/runtime";
import type { UiText } from "@asterism-app/sdk/contracts";
import { sliceRecordField, truncateRecords } from "./inspection.ts";
import { sessionManagerCard } from "../shared/card-appearance.ts";
import { sessionManagerMessages as messages } from "../messages/sessions.ts";
import {
  CreateSessionManager, RefreshSessionManager, SessionArchive, SessionHistory, SessionInspect,
  SessionList, SessionManager, SessionManagerView, SessionReadRecords, SessionRestore,
  SessionSearch, SessionSetState, type SessionManagerCardData,
} from "./contract.ts";

function requireManager(object: ObjectReader) {
  if (object.ref.kind !== SessionManager.kind || !object.snapshot()) {
    throw new PluginApiError("unavailable", "The Session Manager is not available on this session path.");
  }
}

const CARD_CACHE_TTL_MS = 1000;

interface CardDataCache {
  catalog: {
    folders: readonly WorkspaceFolder[];
    folderNames: ReadonlyMap<string, string>;
    counts: SessionManagerCardData["counts"];
    at: number;
  } | null;
  sessions: Map<string, { cursor: string | null; current: SessionManagerCardData["current"]; at: number }>;
}

function buildCardData(
  management: SessionServices,
  sessionId: string,
  options?: { cache?: CardDataCache; cursor?: string | null },
): SessionManagerCardData {
  const now = Date.now();
  const cache = options?.cache;
  let catalog = cache?.catalog && now - cache.catalog.at < CARD_CACHE_TTL_MS ? cache.catalog : null;
  if (!catalog) {
    const folders = management.folders();
    const folderNames = new Map(folders.map(folder => [folder.id, folder.name]));
    const all = management.list();
    let active = 0, sleeping = 0, archived = 0;
    for (const item of all) {
      if (item.lifecycle === "active") active++;
      else if (item.lifecycle === "sleeping") sleeping++;
      else archived++;
    }
    catalog = {
      folders,
      folderNames,
      counts: { active, sleeping, archived, folders: folders.length },
      at: now,
    };
    if (cache) cache.catalog = catalog;
  }

  const cursor = options?.cursor ?? null;
  const cachedSession = cache?.sessions.get(sessionId);
  let currentSummary = cachedSession && cachedSession.cursor === cursor && now - cachedSession.at < CARD_CACHE_TTL_MS
    ? cachedSession.current
    : null;
  if (!currentSummary) {
    const current = management.inspect(sessionId);
    currentSummary = {
      id: current.id,
      title: current.title,
      folderName: current.folderId ? (catalog.folderNames.get(current.folderId) ?? null) : null,
      lifecycle: current.lifecycle,
      completed: current.completed,
      keepAwake: current.keepAwake,
      busy: current.busy,
      timelineCount: current.timelineCount,
      totalCount: current.totalCount,
      branchCount: current.branchCount,
      rewound: current.rewound,
      resourceCount: current.resources.length,
    };
    cache?.sessions.set(sessionId, { cursor, current: currentSummary, at: now });
  }

  return {
    current: currentSummary,
    counts: catalog.counts,
  };
}

function protectedCurrentSession() {
  return {
    kind: "rejected" as const,
    error: {
      code: "current_session_protected",
      message: "The current session is protected and cannot be modified through its own Session Manager.",
      display: messages.protectedCurrentSession,
    },
  };
}

function plainText(value: UiText): string {
  return typeof value === "string" ? value : value.defaultMessage;
}

function mapPluginError(error: unknown) {
  if (error instanceof PluginApiError) {
    return {
      kind: error.code === "conflict" || error.code === "rejected" ? "rejected" as const : "failed" as const,
      error: {
        code: error.reason ?? error.code,
        message: error.message,
        ...(error.display ? { display: error.display } : {}),
      },
    };
  }
  throw error;
}

export default defineModule(plugin => {
  const management = plugin.sessions;
  const cardCache: CardDataCache = { catalog: null, sessions: new Map() };
  const invalidateCache = (sessionId?: string) => {
    cardCache.catalog = null;
    if (sessionId) cardCache.sessions.delete(sessionId);
    else cardCache.sessions.clear();
  };
  plugin.lifetime.signal.addEventListener("abort", () => invalidateCache(), { once: true });

  return {
    resources: [implementResource(SessionManager, SessionManagerView, {
      guidelines: [
        "A Markdown reference [label](session:<session_id>) names a workspace session by its percent-encoded ID. The label is free text. The decoded ID is the sessionId used by Session Manager tools.",
        "Reading a session or its history leaves sleeping and archived sessions inactive. Catalog changes apply only to other sessions and leave their history intact.",
        "Resource IDs found in session records identify objects in those sessions. Discovery here does not link them to you.",
      ],
      card: sessionManagerCard,
      template: { current: [] },
      creation: implementCreation(CreateSessionManager, {
        create: () => ({ title: "Session Manager", data: {} }),
      }),
      project: (_data, object) => buildCardData(management, object.ref.sessionId, {
        cache: cardCache,
        cursor: object.session.snapshot().position.nodeId,
      }),
      inspect: async (_data, object) => {
        const folders = management.folders();
        const folderNames = new Map(folders.map(folder => [folder.id, folder.name]));
        const current = management.inspect(object.ref.sessionId);
        const all = management.list();
        let active = 0, sleeping = 0, archived = 0;
        for (const item of all) {
          if (item.lifecycle === "active") active++;
          else if (item.lifecycle === "sleeping") sleeping++;
          else archived++;
        }
        return {
          currentSession: {
            id: current.id,
            title: current.title,
            folderId: current.folderId,
            folderName: current.folderId ? (folderNames.get(current.folderId) ?? null) : null,
            lifecycle: current.lifecycle,
            completed: current.completed,
            keepAwake: current.keepAwake,
            createdAt: current.createdAt,
            updatedAt: current.updatedAt,
            lastOpenedAt: current.lastOpenedAt,
            busy: current.busy,
            watching: current.watching,
            timelineCount: current.timelineCount,
            totalCount: current.totalCount,
            branchCount: current.branchCount,
            rewound: current.rewound,
            resourceCount: current.resources.length,
          },
          workspace: { active, sleeping, archived, folders: folders.length },
          description: "Workspace session catalog and read-only history browser.",
        };
      },
    })],
    calls: [
      implementCall(RefreshSessionManager, async (_input, { object }) => {
        requireManager(object);
        invalidateCache(object.ref.sessionId);
        return buildCardData(management, object.ref.sessionId, {
          cache: cardCache,
          cursor: object.session.snapshot().position.nodeId,
        });
      }),
    ],
    tools: [
      implementTool(SessionList, {
        async call(_data, _target, args, { object }) {
          try {
            return {
              kind: "succeeded",
              data: {
                currentSessionId: object.ref.sessionId,
                folders: [...management.folders()],
                sessions: [...management.list({ ...args, limit: args.limit ?? 50 })],
              },
            };
          } catch (error) { return mapPluginError(error); }
        },
      }),
      implementTool(SessionInspect, {
        async call(_data, target, _args, { object }) {
          const sessionId = target?.sessionId ?? object.ref.sessionId;
          try {
            const session = management.inspect(sessionId);
            const folder = session.folderId ? management.folders().find(item => item.id === session.folderId) ?? null : null;
            return {
              kind: "succeeded",
              data: {
                isCurrentSession: sessionId === object.ref.sessionId,
                folderName: folder?.name ?? null,
                session: {
                  ...session,
                  resources: [...session.resources],
                  links: [...session.links],
                  contracts: [...session.contracts],
                },
              },
            };
          } catch (error) { return mapPluginError(error); }
        },
      }),
      implementTool(SessionHistory, {
        async call(_data, target, args, { object }) {
          const sessionId = target?.sessionId ?? object.ref.sessionId;
          try {
            const page = management.history(sessionId, {
              scope: args.scope,
              levels: args.levels ?? ["primary", "detail"],
              contracts: args.contracts,
              source: args.source,
              group: args.group,
              from: args.from,
              before: args.before,
              edge: args.edge,
              limit: args.limit,
            });
            return { kind: "succeeded", data: { ...page, items: [...page.items] } };
          } catch (error) { return mapPluginError(error); }
        },
      }),
      implementTool(SessionReadRecords, {
        async call(_data, target, args, { object }) {
          const sessionId = target?.sessionId ?? object.ref.sessionId;
          try {
            if (args.recordId !== undefined && args.fieldPath !== undefined) {
              const [record] = management.readRecords(sessionId, [args.recordId]);
              try {
                const slice = sliceRecordField(record!.data, args.fieldPath, {
                  offset: args.offset,
                  limit: args.limit,
                });
                return { kind: "succeeded", data: { mode: "field" as const, slice: { sessionId, recordId: args.recordId, path: args.fieldPath, ...slice } } };
              } catch (error) {
                if (error instanceof RangeError) throw new PluginApiError("invalid_argument", error.message);
                if (error instanceof Error && error.message.startsWith("Field path not found:")) {
                  throw new PluginApiError("not_found", error.message);
                }
                throw error;
              }
            }
            const rawRecords = management.readRecords(sessionId, args.recordIds!);
            const truncated = truncateRecords(rawRecords.map(record => record.data), {
              maxStringLength: args.maxStringLength,
              maxTotalChars: args.maxTotalChars,
            });
            return {
              kind: "succeeded",
              data: {
                mode: "records" as const,
                sessionId,
                records: rawRecords.map((record, index) => ({
                  ...record,
                  data: truncated[index]!.data,
                  truncatedPaths: truncated[index]!.truncatedPaths,
                })),
              },
            };
          } catch (error) { return mapPluginError(error); }
        },
      }),
      implementTool(SessionSearch, {
        async call(_data, _target, args) {
          try {
            const result = management.search({
              query: args.query,
              sessionIds: args.sessionIds,
              lifecycles: args.lifecycles,
              folderId: args.folderId,
              scope: args.scope,
              levels: args.levels ?? ["primary"],
              contracts: args.contracts,
              source: args.source,
              group: args.group,
              caseSensitive: args.caseSensitive,
              regex: args.regex,
              limit: args.limit,
            });
            return {
              kind: "succeeded",
              data: {
                ...result,
                matches: result.matches.map(match => ({ ...match, contract: match.contract.id })),
              },
            };
          } catch (error) { return mapPluginError(error); }
        },
      }),
      implementTool(SessionSetState, {
        async call(_data, target, args, { object }) {
          if (target.sessionId === object.ref.sessionId) return protectedCurrentSession();
          try {
            let session;
            if (args.folderId !== undefined) session = management.moveToFolder(target.sessionId, args.folderId);
            if (args.completed !== undefined) session = management.setCompleted(target.sessionId, args.completed);
            if (args.keepAwake !== undefined) session = management.setKeepAwake(target.sessionId, args.keepAwake);
            invalidateCache(target.sessionId);
            return { kind: "succeeded", data: { session: session! } };
          } catch (error) { return mapPluginError(error); }
        },
        toModel: ({ session }) =>
          `Updated session ${session.id} (${session.title}): lifecycle=${session.lifecycle}, completed=${session.completed}, keepAwake=${session.keepAwake}, folderId=${session.folderId ?? "null"}.`,
      }),
      implementTool(SessionArchive, {
        async call(_data, target, args, { object }) {
          if (target.sessionId === object.ref.sessionId) return protectedCurrentSession();
          try {
            const result = await management.archive(target.sessionId, { force: args.force });
            if (result.archived) invalidateCache(target.sessionId);
            return {
              kind: "succeeded",
              data: result.archived ? result : { ...result, warnings: [...result.warnings] },
            };
          } catch (error) { return mapPluginError(error); }
        },
        toModel: data => data.archived
          ? `Archived session ${data.session.id} (${data.session.title}) at ${data.session.archivedAt ?? "now"}.`
          : `Archive skipped for active session: busy=${data.busy}, watching=${data.watching}, warnings=${data.warnings.length}${data.warnings.length ? ` (${data.warnings.map(item => `${item.title}: ${plainText(item.warning)}`).join("; ")})` : ""}. Pass force=true to confirm archiving.`,
      }),
      implementTool(SessionRestore, {
        async call(_data, target, _args, { object }) {
          if (target.sessionId === object.ref.sessionId) return protectedCurrentSession();
          try {
            const session = management.restore(target.sessionId);
            invalidateCache(target.sessionId);
            return { kind: "succeeded", data: { session } };
          } catch (error) { return mapPluginError(error); }
        },
        toModel: ({ session }) =>
          `Restored session ${session.id} (${session.title}): lifecycle=${session.lifecycle}, folderId=${session.folderId ?? "null"}.`,
      }),
    ],
  };
});

import type { Json } from "./json.ts";
import type { UiText } from "./i18n.ts";
import type { ActionContract, CreationContract } from "./commands.ts";
import type { ResourceContract } from "./module-contract.ts";
import type { ContentReader } from "./content-runtime.ts";
import type { ModelLiveBlock } from "./models.ts";
import type { ObjectReader, ObjectWriter, SessionReader } from "./objects.ts";
import type { RecordInfo, RecordPreviewPriority, RecordRef } from "./records.ts";
import type { ResourceCreationResult, Source } from "./workspace.ts";

declare const prepared: unique symbol;
/** Host-issued resource preparation, valid only within one session creation attempt. */
export interface PreparedCreation { readonly [prepared]: true }
export interface SessionPreparation {
  readonly signal: AbortSignal;
  prepare<I, S extends Json, O extends Json>(contract: CreationContract<I, S, O>, input: NoInfer<I> & Json): Promise<PreparedCreation>;
  /** Run action parsing and registered preparers for a resource awaiting initialization; this does not execute the action. */
  prepareAction<I, O extends Json>(resource: PreparedCreation, contract: ActionContract<I, O>, input: NoInfer<I> & Json): Promise<O>;
}
export interface ObjectInitializer extends ObjectReader {
  commit(work: (writer: ObjectWriter) => undefined): void;
}
export interface InitialSessionIsland {
  readonly objectId: string;
  readonly size?: number | null;
}
export interface InitialSessionLayout {
  readonly islands: readonly InitialSessionIsland[];
  readonly focusedObjectId?: string | null;
  readonly canvasVisible?: boolean;
}
export interface SessionInitializer extends SessionReader {
  /** Materialize each prepared resource once, preserving its preparation identity. */
  create(prepared: PreparedCreation): ResourceCreationResult;
  /** Establish a directed link from resourceId to receiverId inside the creation transaction. */
  link(receiverId: string, resourceId: string): void;
  /** Set the initial restorable object-island arrangement, focus, and canvas visibility for this session. */
  setInitialLayout(layout: InitialSessionLayout): void;
  object<S extends Json>(contract: ResourceContract<S>, id: string): ObjectInitializer;
}
export interface SessionInitialization {
  title: string;
  /** Synchronous initialization commits session identity, resources, and initial records together. */
  initialize(session: SessionInitializer): undefined;
}
export interface SessionCreation {
  /** The key identifies one accepted creation within this plugin; retries return its existing session. */
  (key: string, prepare: (context: SessionPreparation) => Promise<SessionInitialization>, options?: {
    signal?: AbortSignal;
    content?: ContentReader;
    /** Host folder that receives the session; omitted or null leaves it without a folder. A named folder must still exist when the session commits. */
    folderId?: string | null;
  }): Promise<string>;
}

export type SessionLifecycleState = "active" | "sleeping" | "archived";

export interface WorkspaceFolder {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly createdAt: string;
}

export interface SessionSummary {
  readonly id: string;
  readonly title: string;
  readonly folderId: string | null;
  readonly lifecycle: SessionLifecycleState;
  readonly completed: boolean;
  readonly keepAwake: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastOpenedAt: string;
  readonly archivedAt: string | null;
  readonly busy: boolean;
  readonly watching: boolean;
}

export interface SessionResourceSummary {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
}

export interface SessionLinkSummary {
  readonly resourceId: string;
  readonly receiverId: string;
}

export interface SessionContractCount {
  readonly id: string;
  readonly timelineCount: number;
  readonly totalCount: number;
}

export interface SessionDetails extends SessionSummary {
  readonly cursor: string | null;
  readonly timelineCount: number;
  readonly totalCount: number;
  readonly branchCount: number;
  readonly rewound: boolean;
  readonly resources: readonly SessionResourceSummary[];
  readonly links: readonly SessionLinkSummary[];
  readonly contracts: readonly SessionContractCount[];
}

export interface SessionRecordSummary extends RecordInfo {
  readonly level: RecordPreviewPriority;
  readonly sourceTitle: string | null;
}

export interface SessionHistoryQuery {
  readonly scope: "timeline" | "session";
  readonly levels?: readonly RecordPreviewPriority[];
  readonly contracts?: readonly string[];
  readonly source?: string | null;
  readonly group?: string | null;
  readonly from?: string;
  readonly before?: string;
  readonly edge?: "first" | "last";
  readonly limit?: number;
}

export interface SessionHistoryPage {
  readonly sessionId: string;
  readonly cursor: string | null;
  readonly items: readonly SessionRecordSummary[];
  readonly totalMatched: number;
  readonly truncated: boolean;
}

export interface SessionRecordDetail extends SessionRecordSummary {
  readonly context: { readonly text: string; readonly recipient: string | null } | null;
  readonly data: Json;
}

export interface SessionListFilter {
  readonly lifecycles?: readonly SessionLifecycleState[];
  readonly folderId?: string | null;
  readonly completed?: boolean;
  readonly keepAwake?: boolean;
  readonly query?: string;
  readonly limit?: number;
}

export interface SessionHistorySearchQuery {
  readonly query: string;
  readonly sessionIds?: readonly string[];
  readonly lifecycles?: readonly SessionLifecycleState[];
  readonly folderId?: string | null;
  readonly scope?: "timeline" | "session";
  readonly levels?: readonly RecordPreviewPriority[];
  readonly contracts?: readonly string[];
  readonly source?: string | null;
  readonly group?: string | null;
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly limit?: number;
}

export interface SessionHistorySearchMatch {
  readonly sessionId: string;
  readonly sessionTitle: string;
  readonly lifecycle: SessionLifecycleState;
  readonly recordId: string;
  readonly sequence: number;
  readonly createdAt: string;
  readonly contract: RecordRef;
  readonly level: RecordPreviewPriority;
  readonly source: Source;
  readonly group?: string;
  readonly sourceTitle: string | null;
  readonly jsonPath: string;
  readonly snippet: string;
}

export interface SessionHistorySearchResult {
  readonly matches: readonly SessionHistorySearchMatch[];
  readonly sessionsSearched: number;
  readonly recordsScanned: number;
  readonly truncated: boolean;
}

export interface SessionArchiveWarning {
  readonly objectId: string;
  readonly title: string;
  readonly warning: UiText;
}

export type SessionArchiveResult =
  | { readonly archived: true; readonly session: SessionSummary }
  | { readonly archived: false; readonly warnings: readonly SessionArchiveWarning[]; readonly busy: boolean; readonly watching: boolean };

/** Live streaming block emitted by an active executor in a watched session, attributed to its owning object. */
export type SessionLiveBlock = ModelLiveBlock & { readonly objectId: string; readonly group?: string };

/** Snapshot of active execution progress for one session, shared across GUI and headless observers. */
export interface SessionProgressSnapshot {
  readonly sessionId: string;
  readonly busyObjectIds: readonly string[];
  readonly timelineBusy: boolean;
  readonly live: readonly SessionLiveBlock[];
}

export interface SessionProgressWatch {
  readonly current: SessionProgressSnapshot;
  close(): void;
}

/** Scope covered by a registered user interaction provider. */
export type InteractionScope =
  | { readonly kind: "workspace" }
  | { readonly kind: "session"; readonly sessionId: string };

/** Handle for an active user interaction provider; closing ends the capability for its scope. */
export interface InteractionHandle {
  close(): void;
}

/**
 * Workspace session catalog, atomic session creation, read-only history inspection/search, live progress observation,
 * interaction ownership, and explicit session state controls.
 * `list()` enumerates all non-deleted sessions by default (pass `{ lifecycles: ["active"] }` for active sessions only).
 * Reading sleeping or archived sessions accesses persisted history without waking runtime objects or refreshing inactivity timers.
 */
export interface SessionServices {
  readonly create: SessionCreation;
  folders(): readonly WorkspaceFolder[];
  list(filter?: SessionListFilter): readonly SessionSummary[];
  inspect(sessionId: string): SessionDetails;
  history(sessionId: string, query: SessionHistoryQuery): SessionHistoryPage;
  readRecords(sessionId: string, ids: readonly string[]): readonly SessionRecordDetail[];
  search(query: SessionHistorySearchQuery): SessionHistorySearchResult;
  setCompleted(sessionId: string, completed: boolean): SessionSummary;
  setKeepAwake(sessionId: string, keepAwake: boolean): SessionSummary;
  moveToFolder(sessionId: string, folderId: string | null): SessionSummary;
  /** Renew the inactivity interval and activate a sleeping session. Archived sessions require restore() first. */
  open(sessionId: string): SessionSummary;
  /**
   * Archive a session. Never force archival from an execution hold in the target session.
   * Even without force, accepted archival waits for object-bound work, including tasks with affectsHistory: false.
   * Awaiting archival from that work would make each wait for the other.
   */
  archive(sessionId: string, options?: { readonly force?: boolean }): Promise<SessionArchiveResult>;
  restore(sessionId: string): SessionSummary;
  /**
   * Subscribe to throttled live execution progress (streaming blocks and busy state) for an active session.
   * Watching neither opens the session nor prevents sleep. The subscription ends on sleep, archive, close, abort or plugin shutdown.
   */
  watch(
    sessionId: string,
    listener: (progress: SessionProgressSnapshot) => void,
    options?: { readonly signal?: AbortSignal },
  ): SessionProgressWatch;
  /**
   * Register a user interaction provider for either the whole workspace or a specific active session.
   * Enables requiresInteraction tools while active; when the last provider covering a session closes,
   * any pending requiresInteraction tool calls in that session are cancelled automatically.
   */
  registerInteraction(scope: InteractionScope, options?: { readonly signal?: AbortSignal }): InteractionHandle;
  /** Whether a session is currently covered by at least one registered user interaction provider. */
  isInteractive(sessionId: string): boolean;
}

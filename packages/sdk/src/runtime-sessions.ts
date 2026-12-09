import type { Json } from "./json.ts";
import type { UiText } from "./i18n.ts";
import type { ActionContract, CreationContract } from "./commands.ts";
import type { ResourceContract } from "./module-contract.ts";
import type { ContentReader } from "./content-runtime.ts";
import type { ObjectReader, ObjectWriter, SessionReader } from "./objects.ts";
import type { RecordInfo, RecordPreviewPriority } from "./records.ts";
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

export type SessionLifecycleState = "running" | "sleeping" | "archived";

export interface WorkspaceFolder {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly createdAt: string;
}

export interface ManagedSessionSummary {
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

export interface ManagedSessionResource {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
}

export interface ManagedSessionLink {
  readonly resourceId: string;
  readonly receiverId: string;
}

export interface ManagedSessionContractCount {
  readonly id: string;
  readonly timelineCount: number;
  readonly totalCount: number;
}

export interface ManagedSessionDetails extends ManagedSessionSummary {
  readonly cursor: string | null;
  readonly timelineCount: number;
  readonly totalCount: number;
  readonly branchCount: number;
  readonly rewound: boolean;
  readonly resources: readonly ManagedSessionResource[];
  readonly links: readonly ManagedSessionLink[];
  readonly contracts: readonly ManagedSessionContractCount[];
}

export interface ManagedRecordSummary extends RecordInfo {
  readonly level: RecordPreviewPriority;
  readonly sourceTitle: string | null;
}

export interface ManagedHistoryQuery {
  readonly scope: "timeline" | "session";
  readonly levels?: readonly RecordPreviewPriority[];
  readonly contracts?: readonly string[];
  readonly source?: string | null;
  readonly from?: string;
  readonly before?: string;
  readonly edge?: "first" | "last";
  readonly limit?: number;
}

export interface ManagedHistoryPage {
  readonly sessionId: string;
  readonly cursor: string | null;
  readonly items: readonly ManagedRecordSummary[];
  readonly totalMatched: number;
  readonly truncated: boolean;
}

export interface TruncatedFieldInfo {
  readonly path: string;
  readonly length: number;
  readonly shown: number;
}

export interface ManagedRecordDetail extends ManagedRecordSummary {
  readonly context: { readonly text: string; readonly recipient: string | null } | null;
  readonly data: Json;
  readonly truncatedPaths: readonly TruncatedFieldInfo[];
}

export interface ManagedRecordFieldSlice {
  readonly sessionId: string;
  readonly recordId: string;
  readonly path: string;
  readonly totalLength: number;
  readonly offset: number;
  readonly text: string;
  readonly hasMore: boolean;
  readonly nextOffset: number | null;
}

export interface ManagedSessionListFilter {
  readonly lifecycles?: readonly SessionLifecycleState[];
  readonly folderId?: string | null;
  readonly completed?: boolean;
  readonly keepAwake?: boolean;
  readonly query?: string;
  readonly limit?: number;
}

export interface ManagedHistorySearchQuery {
  readonly query: string;
  readonly sessionIds?: readonly string[];
  readonly lifecycles?: readonly SessionLifecycleState[];
  readonly folderId?: string | null;
  readonly scope?: "timeline" | "session";
  readonly levels?: readonly RecordPreviewPriority[];
  readonly contracts?: readonly string[];
  readonly source?: string | null;
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly limit?: number;
}

export interface ManagedHistorySearchMatch {
  readonly sessionId: string;
  readonly sessionTitle: string;
  readonly lifecycle: SessionLifecycleState;
  readonly recordId: string;
  readonly sequence: number;
  readonly createdAt: string;
  readonly contract: string;
  readonly level: RecordPreviewPriority;
  readonly source: Source;
  readonly sourceTitle: string | null;
  readonly jsonPath: string;
  readonly snippet: string;
}

export interface ManagedHistorySearchResult {
  readonly matches: readonly ManagedHistorySearchMatch[];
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
  | { readonly archived: true; readonly session: ManagedSessionSummary }
  | { readonly archived: false; readonly warnings: readonly SessionArchiveWarning[]; readonly busy: boolean; readonly watching: boolean };

/**
 * Paradigm-independent session catalog, read-only history inspection/search, and explicit session state controls.
 * Reading sleeping or archived sessions accesses persisted history without waking runtime objects or refreshing inactivity timers.
 */
export interface SessionManagementServices {
  folders(): readonly WorkspaceFolder[];
  list(filter?: ManagedSessionListFilter): readonly ManagedSessionSummary[];
  inspect(sessionId: string): ManagedSessionDetails;
  history(sessionId: string, query: ManagedHistoryQuery): ManagedHistoryPage;
  readRecords(sessionId: string, ids: readonly string[], options?: { readonly maxStringLength?: number; readonly maxTotalChars?: number }): readonly ManagedRecordDetail[];
  readRecordField(sessionId: string, recordId: string, path: string, options?: { readonly offset?: number; readonly limit?: number }): ManagedRecordFieldSlice;
  search(query: ManagedHistorySearchQuery): ManagedHistorySearchResult;
  setCompleted(sessionId: string, completed: boolean): ManagedSessionSummary;
  setKeepAwake(sessionId: string, keepAwake: boolean): ManagedSessionSummary;
  moveToFolder(sessionId: string, folderId: string | null): ManagedSessionSummary;
  archive(sessionId: string, options?: { readonly force?: boolean }): Promise<SessionArchiveResult>;
  restore(sessionId: string): ManagedSessionSummary;
}

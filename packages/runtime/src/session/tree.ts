import { randomUUID } from "node:crypto";
import { nanoid } from "nanoid";
import type { DatabaseSync } from "node:sqlite";
import { sessionNodeSchema, type NewNode, type SessionNode, type SessionNodeInfo, type SessionPreview, type SessionPreviewObject } from "../shared/session.ts";
import { SessionError } from "../shared/session-timeline.ts";
import { nodeReads, type NodeQuery, type NodeView, type SequencedNode } from "./view.ts";
import { foldWorkbench, workbenchRecordIds, type FoldedState } from "./fold.ts";
import { SessionStructure, type StructuralNode } from "./structure.ts";
import { deepFreeze } from "../shared/immutable.ts";
import { requireFolder } from "./folders.ts";
import { ResourceCreated, ResourceRenamed, SessionTitleAssigned, type ResourceRef, type Json } from "@asterism-app/sdk/contracts";
export { SessionError } from "../shared/session-timeline.ts";

export type CursorSelection = {
  seq: number;
  fromId: string | null;
  requestedId: string | null;
  selectedId: string | null;
  reason: "user";
  recordedAt: string;
};

export interface StoredSessionCatalogEntry {
  readonly id: string;
  readonly title: string;
  readonly folderId: string | null;
  readonly lifecycle: "active" | "sleeping" | "archived";
  readonly completed: boolean;
  readonly keepAwake: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastOpenedAt: string;
  readonly archivedAt: string | null;
}

export interface StoredSessionStructure {
  readonly sessionId: string;
  readonly cursor: string | null;
  readonly all: readonly SessionNodeInfo[];
  readonly timeline: readonly SessionNodeInfo[];
  readonly branchCount: number;
  readonly rewound: boolean;
  readonly resources: readonly { readonly id: string; readonly kind: string; readonly title: string }[];
  readonly links: readonly { readonly resourceId: string; readonly receiverId: string }[];
  readonly resourceTitles: Readonly<Record<string, string>>;
  readonly contracts: readonly { readonly id: string; readonly timelineCount: number; readonly totalCount: number }[];
}

// Read the opaque group as JSON so escaped characters, including NUL, round-trip exactly as in the full node.
const structureColumns = `id, parent_id AS parentId, seq, contract, session_id AS sessionId,
  json_extract(payload, '$.createdAt') AS createdAt, json_extract(payload, '$.source') AS sourceJson,
  payload -> '$.group' AS groupJson, json_extract(payload, '$.pending') AS pending`;
type StructureRow = Omit<StructuralNode, "source" | "group" | "pending"> & {
  sourceJson: string | null; groupJson: string | null; pending: number | null;
};
function structureNode(row: StructureRow): StructuralNode {
  const { sourceJson, groupJson, pending, ...node } = row;
  return { ...node, source: sourceJson === null ? null : JSON.parse(sourceJson),
    ...(groupJson === null ? {} : { group: JSON.parse(groupJson) }),
    ...(pending === null ? {} : { pending: pending === 1 }) };
}

/** Session tree storage: fixed node identity and ancestry, with one-time completion of explicitly pending operations. */
export class SessionTree {
  constructor(private readonly db: DatabaseSync) {}
  private readonly workbenches = new Map<string, { cursor: string | null; state: FoldedState }>();
  private readonly identities = new Map<string, ResourceRef>();
  private readonly structures = new Map<string, SessionStructure>();
  /** Read handles capture positions and pending bodies, so their reconstructible indexes can be released independently. */
  releaseCache(sessionId: string): void {
    this.structures.delete(sessionId);
    this.workbenches.delete(sessionId);
  }

  /** Creation identity is immutable; reuse committed creation reads and resolved IDs without rereading historical bodies. */
  resourceRef(id: string, sessionId?: string): ResourceRef | null {
    const known = this.identities.get(id);
    if (known) return sessionId === undefined || known.sessionId === sessionId ? known : null;
    // A provisional or uncached resource in a known session must not scan unrelated history.
    const scope = sessionId === undefined ? [] : [sessionId];
    const row = this.db.prepare(`SELECT session_id AS sessionId, json_extract(payload, '$.data.type') AS kind
      FROM session_nodes WHERE ${sessionId === undefined ? "" : "session_id = ? AND "}contract = ?
      AND json_extract(payload, '$.data.id') = ?
      AND EXISTS (SELECT 1 FROM sessions s WHERE s.id = session_nodes.session_id AND s.archived_at IS NULL AND s.sleeping_at IS NULL) LIMIT 1`).get(...scope, ResourceCreated.id, id) as { sessionId: string; kind: string } | undefined;
    if (!row) return null;
    const ref = { ...row, id };
    if (!this.db.isTransaction) this.identities.set(id, ref);
    return ref;
  }

  /** Check ownership in an already available session, including creations on other branches and in the current transaction. */
  hasResourceCreation(sessionId: string, id: string): boolean {
    const known = this.identities.get(id);
    if (known) return known.sessionId === sessionId;
    return this.db.prepare(`SELECT 1 FROM session_nodes WHERE session_id = ? AND contract = ?
      AND json_extract(payload, '$.data.id') = ? LIMIT 1`).get(sessionId, ResourceCreated.id, id) !== undefined;
  }

  /** Always compare with the stored cursor. A rollback or branch switch can leave a different path cached. */
  workbench(sessionId: string): FoldedState {
    const cursor = this.cursor(sessionId);
    const previous = this.workbenches.get(sessionId);
    if (previous?.cursor === cursor) return previous.state;
    const state = deepFreeze(foldWorkbench(this.view(sessionId).read({
      scope: "timeline", contracts: workbenchRecordIds,
    }).map(({ node }) => node)));
    this.workbenches.set(sessionId, { cursor, state });
    return state;
  }

  /** A non-null folder must exist; the membership is part of the session row created in the caller's transaction. */
  create(title: string, id: string = randomUUID(), folderId: string | null = null): string {
    requireFolder(this.db, folderId);
    const now = new Date().toISOString();
    this.db.prepare("INSERT INTO sessions (id, title, initial_title, created_at, last_opened_at, cursor, folder_id) VALUES (?, ?, ?, ?, ?, NULL, ?)")
      .run(id, title, title, now, now, folderId);
    return id;
  }
  /**
   * Host catalog includes sleeping sessions without making their runtime content available.
   * updatedAt is the creation time of the session's most recently appended record on any branch, or the session's own creation time without records.
   */
  list(): { id: string; title: string; createdAt: string; updatedAt: string; completed: boolean; sleeping: boolean; keepAwake: boolean; lastOpenedAt: string }[] {
    return (this.db.prepare(`SELECT id, title, created_at, completed, sleeping_at, keep_awake, last_opened_at,
      COALESCE((SELECT json_extract(payload, '$.createdAt') FROM session_nodes WHERE session_id = sessions.id ORDER BY seq DESC LIMIT 1), created_at) AS updated_at
      FROM sessions WHERE archived_at IS NULL ORDER BY created_at DESC, rowid DESC`).all() as
      { id: string; title: string; created_at: string; updated_at: string; completed: number; sleeping_at: string | null; keep_awake: number; last_opened_at: string }[])
      .map(r => ({ id: r.id, title: r.title, createdAt: r.created_at, updatedAt: r.updated_at, completed: r.completed === 1,
        sleeping: r.sleeping_at !== null, keepAwake: r.keep_awake === 1, lastOpenedAt: r.last_opened_at }));
  }
  /** Active sessions: the runtime catalog. */
  active(): ReturnType<SessionTree["list"]> { return this.list().filter(session => !session.sleeping); }
  sleeping(): ReturnType<SessionTree["list"]> { return this.list().filter(session => session.sleeping); }
  /** Lifecycle of a nonarchived session; null when archived or absent. Reads catalog metadata only. */
  lifecycle(sessionId: string): "active" | "sleeping" | null {
    const row = this.db.prepare("SELECT sleeping_at FROM sessions WHERE id = ? AND archived_at IS NULL").get(sessionId) as { sleeping_at: string | null } | undefined;
    return row ? row.sleeping_at === null ? "active" : "sleeping" : null;
  }
  /** Enter sleep without changing saved history or cursor. The caller settles runtime objects first. */
  sleep(sessionId: string, at = new Date().toISOString()): void {
    this.requireAvailable(sessionId);
    this.db.prepare("UPDATE sessions SET sleeping_at = ? WHERE id = ?").run(at, sessionId);
    this.evict(sessionId);
  }
  /** Refresh the inactivity baseline on every explicit open; return whether runtime objects need waking. */
  open(sessionId: string, at = new Date().toISOString()): boolean {
    const state = this.lifecycle(sessionId);
    if (!state) throw new SessionError("not_found", "Session not found.");
    this.db.prepare("UPDATE sessions SET sleeping_at = NULL, last_opened_at = ? WHERE id = ?").run(at, sessionId);
    return state === "sleeping";
  }
  setKeepAwake(sessionId: string, keepAwake: boolean): void {
    if (!this.db.prepare("UPDATE sessions SET keep_awake = ? WHERE id = ? AND archived_at IS NULL").run(Number(keepAwake), sessionId).changes)
      throw new SessionError("not_found", "Session not found.");
  }
  /** Completion is catalog metadata, independent of execution and historical positions. */
  setCompleted(sessionId: string, completed: boolean): void {
    if (!this.db.prepare("UPDATE sessions SET completed = ? WHERE id = ? AND archived_at IS NULL").run(Number(completed), sessionId).changes)
      throw new SessionError("not_found", "Session not found.");
  }
  /** Every stored session, archived included, or one session by ID; usage statistics resolve names and folders through it. */
  usageCatalog(id?: string): { id: string; title: string; folderId: string | null; status: "active" | "sleeping" | "archived" }[] {
    const rows = (id === undefined
      ? this.db.prepare("SELECT id, title, folder_id, sleeping_at, archived_at FROM sessions").all()
      : this.db.prepare("SELECT id, title, folder_id, sleeping_at, archived_at FROM sessions WHERE id = ?").all(id)) as
      { id: string; title: string; folder_id: string | null; sleeping_at: string | null; archived_at: string | null }[];
    return rows.map(row => ({ id: row.id, title: row.title, folderId: row.folder_id,
      status: row.archived_at !== null ? "archived" : row.sleeping_at !== null ? "sleeping" : "active" }));
  }
  /** Trash catalog: lists sessions themselves without reading their contents. */
  archived(): { id: string; title: string; createdAt: string; archivedAt: string; folderId: string | null }[] {
    return (this.db.prepare("SELECT id, title, created_at, archived_at, folder_id FROM sessions WHERE archived_at IS NOT NULL ORDER BY archived_at DESC, rowid DESC").all() as
      { id: string; title: string; created_at: string; archived_at: string; folder_id: string | null }[])
      .map(r => ({ id: r.id, title: r.title, createdAt: r.created_at, archivedAt: r.archived_at, folderId: r.folder_id }));
  }
  /** Sleeping sessions have already released their resources. Retention begins at collection, not at the missed deadline. */
  archiveSleeping(now: number, days: number | null): { archived: string[]; nextAt: number | null } {
    if (days === null) return { archived: [], nextAt: null };
    const interval = days * 86_400_000;
    const rows = this.db.prepare(`UPDATE sessions SET archived_at = ?
      WHERE archived_at IS NULL AND sleeping_at <= ? RETURNING id`).all(new Date(now).toISOString(), new Date(now - interval).toISOString()) as { id: string }[];
    const { oldest } = this.db.prepare("SELECT MIN(sleeping_at) AS oldest FROM sessions WHERE archived_at IS NULL").get() as { oldest: string | null };
    return { archived: rows.map(row => row.id), nextAt: oldest === null ? null : Date.parse(oldest) + interval };
  }
  /** Mark archived; subsequent reads, writes, and object identity resolution treat the session as absent. */
  archive(sessionId: string, at = new Date().toISOString()): void {
    if (!this.db.prepare("UPDATE sessions SET archived_at = ? WHERE id = ? AND archived_at IS NULL").run(at, sessionId).changes)
      throw new SessionError("not_found", "Session not found.");
    this.evict(sessionId);
  }
  /** Unavailable sessions drop reconstructible caches and resolved resource identities. */
  private evict(sessionId: string): void {
    this.releaseCache(sessionId);
    for (const [id, ref] of this.identities) if (ref.sessionId === sessionId) this.identities.delete(id);
  }
  /** Restore availability and a fresh inactivity baseline without reading session contents. */
  restore(sessionId: string, at = new Date().toISOString()): void {
    if (!this.db.prepare("UPDATE sessions SET archived_at = NULL, sleeping_at = NULL, last_opened_at = ? WHERE id = ? AND archived_at IS NOT NULL").run(at, sessionId).changes)
      throw new SessionError("not_found", "Archived session not found.");
  }
  /** Runtime content has one availability boundary, independent of catalog metadata access. */
  requireAvailable(sessionId: string): { title: string; cursor: string | null } {
    const row = this.db.prepare("SELECT title, cursor FROM sessions WHERE id = ? AND archived_at IS NULL AND sleeping_at IS NULL").get(sessionId) as
      { title: string; cursor: string | null } | undefined;
    if (!row) throw new SessionError("not_found", "Session not found.");
    return row;
  }
  cursor(sessionId: string): string | null { return this.requireAvailable(sessionId).cursor; }
  nodes(sessionId: string): SessionNode[] {
    this.cursor(sessionId);
    return (this.db.prepare("SELECT payload FROM session_nodes WHERE session_id = ? ORDER BY seq").all(sessionId) as { payload: string }[])
      .map(r => sessionNodeSchema.parse(JSON.parse(r.payload)));
  }

  /** Capture unresolved bodies and share an already folded workbench only at the same committed cursor. */
  view(sessionId: string): NodeView {
    const row = this.requireAvailable(sessionId);
    const upperSeq = this.head(sessionId);
    const pending = new Map((this.db.prepare("SELECT payload FROM session_nodes WHERE session_id = ? AND json_extract(payload, '$.pending') = 1")
      .all(sessionId) as { payload: string }[]).map(({ payload }) => {
        const node = sessionNodeSchema.parse(JSON.parse(payload));
        return [node.id, node] as const;
      }));
    return { id: sessionId, title: row.title, nodeId: row.cursor,
      cachedWorkbench: this.db.isTransaction ? undefined : () => {
        const cached = this.workbenches.get(sessionId);
        return cached?.cursor === row.cursor ? cached.state : undefined;
      },
      timelineIds: () => this.pathNodes(sessionId, row.cursor).map(node => node.id),
      ...nodeReads(query => this.indexView(sessionId, row.cursor, upperSeq, query, pending),
        selected => this.readSelected(sessionId, selected, pending)) };
  }

  /** Committed structure index; rows enter only outside transactions, so rollback and reused positions cannot leave stale entries. */
  private structure(sessionId: string): SessionStructure {
    let structure = this.structures.get(sessionId);
    if (!structure) { structure = new SessionStructure(); this.structures.set(sessionId, structure); }
    if (!this.db.isTransaction) {
      const rows = this.db.prepare(`SELECT ${structureColumns} FROM session_nodes WHERE session_id = ? AND seq > ? ORDER BY seq`)
        .iterate(sessionId, structure.head) as Iterable<StructureRow>;
      for (const row of rows) structure.add(structureNode(row));
    }
    return structure;
  }

  /** Root-to-node path: committed ancestry from the index and any uncommitted tail from storage. */
  private path(sessionId: string, nodeId: string | null) {
    const structure = this.structure(sessionId), tail: StructuralNode[] = [];
    let read: ReturnType<DatabaseSync["prepare"]> | undefined;
    let id = nodeId;
    while (id !== null && !structure.get(id)) {
      read ??= this.db.prepare(`SELECT ${structureColumns} FROM session_nodes WHERE session_id = ? AND id = ?`);
      const row = read.get(sessionId, id) as StructureRow | undefined;
      if (!row) throw new SessionError("not_found", "Session node not found.");
      if (tail.length && row.seq >= tail.at(-1)!.seq) throw new SessionError("conflict", "Session ancestry is outside its append order.");
      tail.push(structureNode(row));
      id = row.parentId;
    }
    if (tail.length && id !== null && structure.get(id)!.seq >= tail.at(-1)!.seq)
      throw new SessionError("conflict", "Session ancestry is outside its append order.");
    return { structure, length: structure.locate(id), tail: tail.reverse() };
  }
  private pathNodes(sessionId: string, nodeId: string | null): StructuralNode[] {
    const { structure, length, tail } = this.path(sessionId, nodeId);
    return structure.select({ scope: "timeline" }, length, tail);
  }

  private readNodes(entries: Iterable<{ id: string }>, pending?: ReadonlyMap<string, SessionNode>): SessionNode[] {
    const read = this.db.prepare("SELECT payload FROM session_nodes WHERE id = ?");
    return Array.from(entries, ({ id }) => {
      const captured = pending?.get(id);
      if (captured) return structuredClone(captured);
      const row = read.get(id) as { payload: string } | undefined;
      if (!row) throw new SessionError("not_found", "Session node not found.");
      return sessionNodeSchema.parse(JSON.parse(row.payload));
    });
  }

  private readSelected(sessionId: string, selected: readonly SessionNodeInfo[], pending: ReadonlyMap<string, SessionNode>): SequencedNode[] {
    const nodes = this.readNodes(selected, pending);
    this.learnCreations(sessionId, nodes);
    return nodes.map((node, index) => ({ node, sequence: selected[index]!.sequence }));
  }

  /** A committed creation can be learned from a published batch or a historical read. */
  private learnCreations(sessionId: string, nodes: readonly SessionNode[]) {
    const creations = nodes.filter(node => node.contract === ResourceCreated.id && node.pending !== true);
    // Captured reads after sleep or archival cannot restore resource availability.
    if (creations.length && !this.db.isTransaction && this.lifecycle(sessionId) === "active") {
      for (const node of creations) {
        const created = ResourceCreated.schema.safeParse(node.data);
        if (created.success) this.identities.set(created.data.id, { sessionId, id: created.data.id, kind: created.data.type });
      }
    }
  }

  private indexView(sessionId: string, nodeId: string | null, upperSeq: number, query: NodeQuery, pending: ReadonlyMap<string, SessionNode>): SessionNodeInfo[] {
    let structure: SessionStructure, selected: StructuralNode[];
    if (query.scope === "timeline") {
      const path = this.path(sessionId, nodeId);
      structure = path.structure;
      selected = structure.select(query, path.length, path.tail);
    } else {
      structure = this.structure(sessionId);
      const extra = upperSeq > structure.head
        ? (this.db.prepare(`SELECT ${structureColumns} FROM session_nodes WHERE session_id = ? AND seq > ? AND seq <= ? ORDER BY seq`)
          .all(sessionId, structure.head, upperSeq) as unknown as StructureRow[]).map(structureNode)
        : [];
      selected = structure.select(query, structure.rank(upperSeq), extra);
    }
    return selected.map(({ seq, ...node }) => ({ ...node, sequence: this.sequenceOf(sessionId, seq, structure),
      ...(node.pending === undefined ? {} : { pending: pending.has(node.id) }) }));
  }

  /** One-based session order of an append position; positions above the index count only the unindexed rows from storage. */
  private sequenceOf(sessionId: string, seq: number, structure: SessionStructure): number {
    const indexed = structure.rank(seq);
    if (seq <= structure.head) return indexed;
    return indexed + Number((this.db.prepare("SELECT COUNT(*) AS count FROM session_nodes WHERE session_id = ? AND seq > ? AND seq <= ?")
      .get(sessionId, structure.head, seq) as { count: number }).count);
  }

  /** Records committed in this batch already have bodies; fill in their session order only. */
  sequences(sessionId: string, nodes: readonly SessionNode[]): number[] {
    if (!nodes.length) return [];
    const structure = this.structure(sessionId);
    let position: ReturnType<DatabaseSync["prepare"]> | undefined;
    return nodes.map(node => {
      let seq = structure.get(node.id)?.seq;
      if (seq === undefined) {
        position ??= this.db.prepare("SELECT seq FROM session_nodes WHERE session_id = ? AND id = ?");
        seq = (position.get(sessionId, node.id) as { seq: number } | undefined)?.seq;
      }
      if (seq === undefined) throw new SessionError("not_found", "Session node not found.");
      return this.sequenceOf(sessionId, seq, structure);
    });
  }

  /** Append at the current timeline end at commit time and advance the cursor; does not support writing to arbitrary tree nodes. */
  appendToTimeline(sessionId: string, node: NewNode): SessionNode {
    const parentId = this.cursor(sessionId);
    const full = sessionNodeSchema.parse({ ...node, id: nanoid(16), sessionId, parentId, createdAt: new Date().toISOString() });
    // savepoints can nest in application transactions; nodes and cursors save or roll back together.
    this.db.exec("SAVEPOINT append_session_node");
    try {
      this.db.prepare("INSERT INTO session_nodes (id, session_id, parent_id, payload) VALUES (?, ?, ?, ?)")
        .run(full.id, sessionId, parentId, JSON.stringify(full));
      this.db.prepare("UPDATE sessions SET cursor = ? WHERE id = ?").run(full.id, sessionId);
      this.db.exec("RELEASE append_session_node");
    } catch (error) {
      this.db.exec("ROLLBACK TO append_session_node; RELEASE append_session_node");
      throw error;
    }
    // A direct non-structural append preserves the frozen fold. Never bridge an unread
    // resource change or a different parent, even within the same transaction.
    const cached = this.workbenches.get(sessionId);
    if (cached?.cursor === parentId && !workbenchRecordIds.includes(full.contract)) cached.cursor = full.id;
    return full;
  }

  node(sessionId: string, id: string): SessionNode {
    this.cursor(sessionId);
    const row = this.db.prepare("SELECT payload FROM session_nodes WHERE session_id = ? AND id = ?").get(sessionId, id) as { payload: string } | undefined;
    if (!row) throw new SessionError("not_found", "Session record not found.");
    return sessionNodeSchema.parse(JSON.parse(row.payload));
  }

  /** Fill a pending record once; its original position, identity, and source remain unchanged. */
  complete(sessionId: string, id: string, finish: (record: SessionNode) => Json): SessionNode {
    const node = this.node(sessionId, id);
    if (node.pending !== true) throw new SessionError("conflict", "The record is not pending.");
    const completed = sessionNodeSchema.parse({ ...node, data: finish(structuredClone(node)), pending: false });
    this.db.prepare("UPDATE session_nodes SET payload = ? WHERE session_id = ? AND id = ?")
      .run(JSON.stringify(completed), sessionId, id);
    return completed;
  }

  /** Select a historical position; callers must ensure sessions are settled. Every node is a valid position without snapping. */
  select(sessionId: string, nodeId: string | null): string | null {
    const from = this.cursor(sessionId);
    if (nodeId !== null && !this.db.prepare("SELECT 1 FROM session_nodes WHERE session_id = ? AND id = ?").get(sessionId, nodeId))
      throw new SessionError("not_found", "Session node not found.");
    this.db.exec("SAVEPOINT select_session_cursor");
    try {
      this.db.prepare(`INSERT INTO cursor_selections (session_id, from_id, requested_id, selected_id, reason, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(sessionId, from, nodeId, nodeId, "user", new Date().toISOString());
      this.db.prepare("UPDATE sessions SET cursor = ? WHERE id = ?").run(nodeId, sessionId);
      const assignment = this.view(sessionId).read({ scope: "timeline", contracts: [SessionTitleAssigned.id], edge: "last" })[0];
      const title = assignment ? SessionTitleAssigned.schema.parse(assignment.node.data).title
        : (this.db.prepare("SELECT initial_title AS title FROM sessions WHERE id = ?").get(sessionId) as { title: string }).title;
      this.setTitle(sessionId, title);
      this.db.exec("RELEASE select_session_cursor");
    } catch (error) {
      this.db.exec("ROLLBACK TO select_session_cursor; RELEASE select_session_cursor");
      throw error;
    }
    return nodeId;
  }

  cursorSelections(sessionId: string): CursorSelection[] {
    this.cursor(sessionId);
    return this.db.prepare(`SELECT seq, from_id AS fromId, requested_id AS requestedId, selected_id AS selectedId,
      reason, recorded_at AS recordedAt FROM cursor_selections WHERE session_id = ? ORDER BY seq`).all(sessionId) as CursorSelection[];
  }

  /** Maximum committed node sequence number; notifications and queries use it to determine freshness. */
  head(sessionId: string): number {
    return Number((this.db.prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM session_nodes WHERE session_id = ?").get(sessionId) as { seq: number }).seq);
  }
  /** Committed nodes with sequence numbers above seq; post-commit notifications use this to obtain batch records. */
  since(sessionId: string, seq: number): SessionNode[] {
    const nodes = (this.db.prepare("SELECT payload FROM session_nodes WHERE session_id = ? AND seq > ? ORDER BY seq").all(sessionId, seq) as { payload: string }[])
      .map(row => sessionNodeSchema.parse(JSON.parse(row.payload)));
    this.learnCreations(sessionId, nodes);
    return nodes;
  }
  /** Overwrite session titles without appending nodes. */
  setTitle(sessionId: string, text: string): void {
    this.db.prepare("UPDATE sessions SET title = ? WHERE id = ?").run(text, sessionId);
  }
  /** Execution cursor; undefined before session creation, for before/after commit comparisons. */
  position(sessionId: string): string | null | undefined {
    return (this.db.prepare("SELECT cursor FROM sessions WHERE id = ? AND archived_at IS NULL").get(sessionId) as { cursor: string | null } | undefined)?.cursor;
  }
  /** null before session creation, for before/after commit comparisons. */
  titleOf(sessionId: string): string | null {
    return (this.db.prepare("SELECT title FROM sessions WHERE id = ? AND archived_at IS NULL").get(sessionId) as { title: string } | undefined)?.title ?? null;
  }
  title(sessionId: string): string {
    const title = this.titleOf(sessionId);
    if (title === null) throw new SessionError("not_found", "Session not found.");
    return title;
  }
  /** Read root-to-end timelines; omitted at uses the execution cursor. Reading neither activates positions nor grants append capability. */
  timeline(sessionId: string, at?: string | null): SessionNode[] {
    const cursor = this.cursor(sessionId);
    return this.readNodes(this.pathNodes(sessionId, at === undefined ? cursor : at));
  }

  /** Navigable identities on the saved path, without projecting plugin instances or reading conversation bodies. */
  savedResources(sessionId: string): SessionPreviewObject[] {
    const session = this.db.prepare("SELECT cursor FROM sessions WHERE id = ? AND archived_at IS NULL").get(sessionId) as
      { cursor: string | null } | undefined;
    if (!session) throw new SessionError("not_found", "Session not found.");
    const cached = this.workbenches.get(sessionId);
    const state = cached?.cursor === session.cursor ? cached.state : foldWorkbench(this.readNodes(this.db.prepare(`
      WITH RECURSIVE path(id, parent_id, contract, seq) AS (
        SELECT id, parent_id, contract, seq FROM session_nodes WHERE session_id = ? AND id = ?
        UNION ALL
        SELECT n.id, n.parent_id, n.contract, n.seq FROM session_nodes n JOIN path p ON n.id = p.parent_id
        WHERE n.session_id = ? AND n.seq < p.seq
      )
      SELECT id FROM path WHERE contract IN (${workbenchRecordIds.map(() => "?").join(",")}) ORDER BY seq
    `).all(sessionId, session.cursor, sessionId, ...workbenchRecordIds) as { id: string }[]));
    return state.objects.map(({ id, kind, title }) => ({ id, kind, title }));
  }

  /**
   * Read-only preview summary at the session's execution cursor, independent of sleep or archive state.
   * Does not wake runtime objects, touch last_opened_at, or populate active caches.
   */
  preview(sessionId: string, recentLimit = 24): SessionPreview {
    const session = this.db.prepare("SELECT cursor FROM sessions WHERE id = ?").get(sessionId) as { cursor: string | null } | undefined;
    if (!session) throw new SessionError("not_found", "Session not found.");
    const rows = this.db.prepare("SELECT id, parent_id AS parentId, contract FROM session_nodes WHERE session_id = ? ORDER BY seq")
      .all(sessionId) as { id: string; parentId: string | null; contract: string }[];
    if (!rows.length) {
      return { sessionId, objects: [], recent: [], resourceTitles: {}, timelineCount: 0, totalCount: 0, branchCount: 0, rewound: false };
    }
    const byId = new Map<string, { id: string; parentId: string | null; contract: string }>();
    const extended = new Set<string | null>();
    let branchCount = 1;
    for (const row of rows) {
      byId.set(row.id, row);
      if (extended.has(row.parentId)) branchCount++;
      extended.add(row.parentId);
    }
    const path: { id: string; parentId: string | null; contract: string }[] = [];
    for (let id = session.cursor; id !== null;) {
      const node = byId.get(id);
      if (!node) throw new SessionError("not_found", "Session node not found.");
      if (path.length >= byId.size) throw new SessionError("conflict", "Session tree contains a cycle.");
      path.push(node);
      id = node.parentId;
    }
    path.reverse();
    const workbenchContracts = new Set(workbenchRecordIds);
    const omittedRecentContracts = new Set([...workbenchRecordIds, SessionTitleAssigned.id]);
    const workbenchEntries = path.filter(node => workbenchContracts.has(node.contract));
    const workbenchNodes = this.readNodes(workbenchEntries);
    const folded = foldWorkbench(workbenchNodes);
    const resourceTitles: Record<string, string> = {};
    for (const node of workbenchNodes) {
      if (node.contract === ResourceCreated.id) {
        const parsed = ResourceCreated.schema.safeParse(node.data);
        if (parsed.success) resourceTitles[parsed.data.id] = parsed.data.title;
      } else if (node.contract === ResourceRenamed.id) {
        const parsed = ResourceRenamed.schema.safeParse(node.data);
        if (parsed.success) resourceTitles[parsed.data.id] = parsed.data.title;
      }
    }
    const recentEntries = recentLimit > 0
      ? path.filter(node => !omittedRecentContracts.has(node.contract)).slice(-recentLimit)
      : [];
    const recent = this.readNodes(recentEntries);
    return {
      sessionId,
      objects: folded.objects.map(({ id, kind, title }) => ({ id, kind, title })),
      recent,
      resourceTitles,
      timelineCount: path.length,
      totalCount: rows.length,
      branchCount,
      rewound: extended.has(session.cursor),
    };
  }

  /** Complete catalog metadata across active, sleeping, and archived sessions without reading contents or waking runtime objects. */
  catalogAll(): StoredSessionCatalogEntry[] {
    const rows = this.db.prepare(`SELECT id, title, folder_id, created_at, completed, sleeping_at, keep_awake, last_opened_at, archived_at,
      COALESCE((SELECT json_extract(payload, '$.createdAt') FROM session_nodes WHERE session_id = sessions.id ORDER BY seq DESC LIMIT 1), created_at) AS updated_at
      FROM sessions ORDER BY CASE WHEN archived_at IS NULL THEN 0 ELSE 1 END, COALESCE(archived_at, created_at) DESC, rowid DESC`).all() as {
      id: string; title: string; folder_id: string | null; created_at: string; updated_at: string;
      completed: number; sleeping_at: string | null; keep_awake: number; last_opened_at: string; archived_at: string | null;
    }[];
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      folderId: row.folder_id,
      lifecycle: row.archived_at !== null ? "archived" : row.sleeping_at !== null ? "sleeping" : "active",
      completed: row.completed === 1,
      keepAwake: row.keep_awake === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastOpenedAt: row.last_opened_at,
      archivedAt: row.archived_at,
    }));
  }

  /** Single session metadata across any lifecycle state without waking runtime objects. */
  catalogEntry(sessionId: string): StoredSessionCatalogEntry {
    const row = this.db.prepare(`SELECT id, title, folder_id, created_at, completed, sleeping_at, keep_awake, last_opened_at, archived_at,
      COALESCE((SELECT json_extract(payload, '$.createdAt') FROM session_nodes WHERE session_id = sessions.id ORDER BY seq DESC LIMIT 1), created_at) AS updated_at
      FROM sessions WHERE id = ?`).get(sessionId) as {
      id: string; title: string; folder_id: string | null; created_at: string; updated_at: string;
      completed: number; sleeping_at: string | null; keep_awake: number; last_opened_at: string; archived_at: string | null;
    } | undefined;
    if (!row) throw new SessionError("not_found", "Session not found.");
    return {
      id: row.id,
      title: row.title,
      folderId: row.folder_id,
      lifecycle: row.archived_at !== null ? "archived" : row.sleeping_at !== null ? "sleeping" : "active",
      completed: row.completed === 1,
      keepAwake: row.keep_awake === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastOpenedAt: row.last_opened_at,
      archivedAt: row.archived_at,
    };
  }

  /** Read-only persisted tree, workbench topology, resource titles, and contract counts for any lifecycle state without waking or caching. */
  inspectStored(sessionId: string): StoredSessionStructure {
    const session = this.db.prepare("SELECT cursor FROM sessions WHERE id = ?").get(sessionId) as { cursor: string | null } | undefined;
    if (!session) throw new SessionError("not_found", "Session not found.");
    const rows = (this.db.prepare(`SELECT ${structureColumns} FROM session_nodes WHERE session_id = ? ORDER BY seq`)
      .all(sessionId) as unknown as StructureRow[]).map(structureNode);
    const all: SessionNodeInfo[] = rows.map(({ seq: _seq, ...node }, index) => ({ ...node, sequence: index + 1 }));
    if (!all.length) {
      return {
        sessionId, cursor: session.cursor, all: [], timeline: [], branchCount: 0, rewound: false,
        resources: [], links: [], resourceTitles: {}, contracts: [],
      };
    }
    const byId = new Map<string, SessionNodeInfo>();
    const extended = new Set<string | null>();
    let branchCount = 1;
    const contractCounts = new Map<string, { timelineCount: number; totalCount: number }>();
    for (const node of all) {
      byId.set(node.id, node);
      if (extended.has(node.parentId)) branchCount++;
      extended.add(node.parentId);
      const count = contractCounts.get(node.contract) ?? { timelineCount: 0, totalCount: 0 };
      count.totalCount++;
      contractCounts.set(node.contract, count);
    }
    const timeline: SessionNodeInfo[] = [];
    for (let id = session.cursor; id !== null;) {
      const node = byId.get(id);
      if (!node) throw new SessionError("not_found", "Session node not found.");
      if (timeline.length >= byId.size) throw new SessionError("conflict", "Session tree contains a cycle.");
      timeline.push(node);
      id = node.parentId;
    }
    timeline.reverse();
    for (const node of timeline) {
      const count = contractCounts.get(node.contract)!;
      count.timelineCount++;
    }
    const workbenchContracts = new Set(workbenchRecordIds);
    const timelineWorkbench = this.readNodes(timeline.filter(node => workbenchContracts.has(node.contract)));
    const folded = foldWorkbench(timelineWorkbench);
    const titleEntries = all.filter(node => node.contract === ResourceCreated.id || node.contract === ResourceRenamed.id);
    const titleNodes = this.readNodes(titleEntries);
    const resourceTitles: Record<string, string> = {};
    for (const node of titleNodes) {
      if (node.contract === ResourceCreated.id) {
        const parsed = ResourceCreated.schema.safeParse(node.data);
        if (parsed.success) resourceTitles[parsed.data.id] = parsed.data.title;
      } else if (node.contract === ResourceRenamed.id) {
        const parsed = ResourceRenamed.schema.safeParse(node.data);
        if (parsed.success) resourceTitles[parsed.data.id] = parsed.data.title;
      }
    }
    for (const object of folded.objects) resourceTitles[object.id] = object.title;
    const contracts = [...contractCounts.entries()]
      .map(([id, counts]) => ({ id, ...counts }))
      .sort((a, b) => b.timelineCount - a.timelineCount || b.totalCount - a.totalCount || a.id.localeCompare(b.id));
    return {
      sessionId,
      cursor: session.cursor,
      all,
      timeline,
      branchCount,
      rewound: extended.has(session.cursor),
      resources: folded.objects.map(({ id, kind, title }) => ({ id, kind, title })),
      links: folded.links.map(({ resourceId, receiverId }) => ({ resourceId, receiverId })),
      resourceTitles,
      contracts,
    };
  }

  /** Read persisted record bodies by identity across any lifecycle state without waking runtime objects. */
  readStoredNodes(sessionId: string, ids: readonly string[]): Map<string, SessionNode> {
    if (!this.db.prepare("SELECT 1 FROM sessions WHERE id = ?").get(sessionId))
      throw new SessionError("not_found", "Session not found.");
    const read = this.db.prepare("SELECT payload FROM session_nodes WHERE session_id = ? AND id = ?");
    const result = new Map<string, SessionNode>();
    for (const id of ids) {
      if (result.has(id)) continue;
      const row = read.get(sessionId, id) as { payload: string } | undefined;
      if (!row) throw new SessionError("not_found", "Session record not found.");
      result.set(id, sessionNodeSchema.parse(JSON.parse(row.payload)));
    }
    return result;
  }
}

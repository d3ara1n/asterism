import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionTree } from "./tree.ts";
import { sessionSchemaSql } from "./schema.ts";
import { attached, created, event, removed } from "./test-nodes.ts";
import { ResourceRenamed, SessionTitleAssigned } from "@asterism-app/sdk/contracts";

const databases: DatabaseSync[] = [];
afterEach(() => { for (const db of databases.splice(0)) db.close(); });
function setup() {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  db.exec(sessionSchemaSql);
  const tree = new SessionTree(db);
  return { db, tree, s: tree.create("S") };
}
const record = (value: string) => event("example.plugin/opaque", { value });

// Timeline contract: all records append along the current cursor and node/cursor changes commit atomically.
describe("Session-level flat tree", () => {
  it("unknown domain payloads persist unchanged and remain readable after reopen", () => {
    const { db, tree, s } = setup();
    const payload = { custom: { values: [1, null, "opaque"] }, format: "plugin-owned" };
    const saved = tree.appendToTimeline(s, event("example.plugin/unknown", payload));
    expect(tree.cursor(s)).toBe(saved.id);
    expect(new SessionTree(db).nodes(s)).toMatchObject([{ id: saved.id, data: payload }]);
  });

  it("reads do not write selection logs; explicit selection saves original and actual positions without changing history", () => {
    const { tree, s } = setup();
    const first = tree.appendToTimeline(s, record("first"));
    const last = tree.appendToTimeline(s, record("last"));
    const original = tree.nodes(s);
    tree.timeline(s, first.id);
    expect(tree.cursorSelections(s)).toEqual([]);
    expect(tree.select(s, first.id)).toBe(first.id);
    expect(tree.cursorSelections(s)).toEqual([expect.objectContaining({
      fromId: last.id, requestedId: first.id, selectedId: first.id, reason: "user",
    })]);
    tree.select(s, null);
    expect(tree.cursorSelections(s).at(-1)).toMatchObject({ fromId: first.id, requestedId: null, selectedId: null });
    expect(tree.nodes(s)).toEqual(original);
  });

  it("cursor or selection-log write failure rolls back both and can nest within outer transactions", () => {
    const { db, tree, s } = setup();
    const input = tree.appendToTimeline(s, record("go"));
    db.exec("CREATE TRIGGER fail_cursor BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'Cursor failed'); END;");
    expect(() => tree.select(s, null)).toThrow("Cursor failed");
    expect(tree.cursorSelections(s)).toEqual([]);
    expect(tree.cursor(s)).toBe(input.id);
    db.exec("DROP TRIGGER fail_cursor");
    db.exec("CREATE TRIGGER fail_selection BEFORE INSERT ON cursor_selections BEGIN SELECT RAISE(ABORT, 'Audit failed'); END;");
    expect(() => tree.select(s, null)).toThrow("Audit failed");
    expect(tree.cursor(s)).toBe(input.id);
    db.exec("DROP TRIGGER fail_selection");
    db.exec("BEGIN"); tree.select(s, null); db.exec("ROLLBACK");
    expect(tree.cursorSelections(s)).toEqual([]);
    expect(tree.cursor(s)).toBe(input.id);
  });

  it("forks preserve old descendants and new paths append only from selected positions", () => {
    const { tree, s } = setup();
    const first = tree.appendToTimeline(s, record("first"));
    const old = tree.appendToTimeline(s, record("old branch"));
    tree.select(s, first.id);
    const next = tree.appendToTimeline(s, record("new branch"));
    expect(tree.nodes(s).map(node => node.id)).toEqual([first.id, old.id, next.id]);
    expect(tree.timeline(s).map(node => node.id)).toEqual([first.id, next.id]);
    expect(next.parentId).toBe(first.id);
  });

  // The catalog update time reflects the latest stored change, not the visible branch or history selection.
  it("catalog update time follows the latest appended record on any branch and falls back to creation", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.parse("2025-01-01T00:00:00Z"));
      const { tree, s } = setup();
      expect(tree.list()[0]).toMatchObject({ updatedAt: "2025-01-01T00:00:00.000Z" });
      vi.setSystemTime(Date.parse("2025-01-02T00:00:00Z"));
      const first = tree.appendToTimeline(s, record("first"));
      vi.setSystemTime(Date.parse("2025-01-03T00:00:00Z"));
      tree.appendToTimeline(s, record("abandoned branch"));
      vi.setSystemTime(Date.parse("2025-01-04T00:00:00Z"));
      tree.select(s, first.id);
      expect(tree.list()[0]).toMatchObject({ updatedAt: "2025-01-03T00:00:00.000Z" });
    } finally { vi.useRealTimers(); }
  });

  it("records with audit metadata append consecutively with later records and every record is selectable and advances the cursor", () => {
    const { tree, s } = setup();
    const input = tree.appendToTimeline(s, record("first"));
    const partial = tree.appendToTimeline(s, event("example.plugin/partial", { complete: false, usage: { total: 7 } }));
    expect(tree.cursor(s)).toBe(partial.id);
    const next = tree.appendToTimeline(s, record("next"));
    expect(next.parentId).toBe(partial.id);
    expect(tree.timeline(s).map(node => node.id)).toEqual([input.id, partial.id, next.id]);
    expect(tree.select(s, partial.id)).toBe(partial.id);
  });

  it("cursor update failures also roll back appended nodes", () => {
    const { db, tree, s } = setup();
    db.exec("CREATE TRIGGER fail_cursor BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'Cursor failed'); END;");
    expect(() => tree.appendToTimeline(s, record("hello"))).toThrow("Cursor failed");
    expect(tree.nodes(s)).toEqual([]);
    expect(tree.cursor(s)).toBeNull();
  });

  // Workbench contract: appends, backtracking, side-branch selection, and reopen reconstruct presence and relationships from execution paths.
  it("workbenches rebuild with cursors without including side-branch objects or links", () => {
    const { db, tree, s } = setup();
    tree.appendToTimeline(s, created("agent-a", "A"));
    tree.appendToTimeline(s, created("agent-b", "B"));
    const linked = tree.appendToTimeline(s, attached("agent-a", "agent-b"));
    expect(tree.workbench(s).links).toEqual([{ receiverId: "agent-a", resourceId: "agent-b" }]);
    const removedNode = tree.appendToTimeline(s, removed("agent-b"));
    expect(tree.workbench(s).objects.map(object => object.id)).toEqual(["agent-a"]);
    expect(tree.workbench(s).links).toEqual([]);
    tree.select(s, linked.id);
    expect(tree.workbench(s).objects.map(object => object.id)).toEqual(["agent-a", "agent-b"]);
    tree.appendToTimeline(s, event("resource_detached", { id: "agent-b", receiverId: "agent-a" }));
    const branch = tree.appendToTimeline(s, created("branch-only", "Branch"));
    expect(tree.workbench(s).links).toEqual([]);
    tree.select(s, removedNode.id);
    expect(tree.workbench(s).objects.map(object => object.id)).toEqual(["agent-a"]);
    tree.select(s, branch.id);
    expect(new SessionTree(db).workbench(s).objects.map(object => object.id)).toEqual(["agent-a", "agent-b", "branch-only"]);
  });

  // Derived state read within commits cannot cross rollback boundaries, which could wrongly allow resources or reuse invalid authorization.
  it("after rebuilding within a rolled-back transaction, the next read restores presence and links from the actual cursor", () => {
    const { db, tree, s } = setup();
    tree.appendToTimeline(s, created("a", "A"));
    tree.appendToTimeline(s, created("b", "B"));
    tree.appendToTimeline(s, attached("a", "b"));
    const before = tree.workbench(s);
    db.exec("BEGIN");
    tree.appendToTimeline(s, removed("b"));
    expect(tree.workbench(s).links).toEqual([]);
    expect(tree.workbench(s).objects.map(object => object.id)).toEqual(["a"]);
    db.exec("ROLLBACK");
    expect(tree.workbench(s)).toEqual(before);
    expect(before.links).toEqual([{ receiverId: "a", resourceId: "b" }]);
  });

  it("does not carry a provisional removal through an ordinary append after a savepoint rollback", () => {
    const { db, tree, s } = setup();
    tree.appendToTimeline(s, created("a", "A"));
    tree.appendToTimeline(s, created("b", "B"));
    tree.appendToTimeline(s, attached("a", "b"));
    const linked = tree.workbench(s);
    db.exec("BEGIN; SAVEPOINT inner");
    tree.appendToTimeline(s, removed("b"));
    tree.appendToTimeline(s, record("after removal"));
    expect(tree.workbench(s).links).toEqual([]);
    db.exec("ROLLBACK TO inner; RELEASE inner");
    tree.appendToTimeline(s, record("after rollback"));
    expect(tree.workbench(s)).toEqual(linked);
    db.exec("COMMIT");
    expect(tree.savedResources(s).map(item => item.id)).toEqual(["a", "b"]);
  });
});

describe("Resource identities learned from record reads", () => {
  it("recognizes creations outside the selected branch only in their owning session", () => {
    const { tree, s } = setup();
    tree.appendToTimeline(s, created("historical", "Historical"));
    tree.select(s, null);
    const other = tree.create("Other");
    expect(tree.resourceRef("historical", other)).toBeNull();
    expect(tree.resourceRef("historical", s)).toMatchObject({ sessionId: s });
    expect(tree.resourceRef("historical", other)).toBeNull();
    expect(tree.hasResourceCreation(s, "historical")).toBe(true);
    expect(tree.hasResourceCreation(other, "historical")).toBe(false);
  });

  it("does not retain a session-local creation check after rollback", () => {
    const { db, tree, s } = setup();
    db.exec("BEGIN");
    tree.appendToTimeline(s, created("provisional", "Provisional"));
    expect(tree.hasResourceCreation(s, "provisional")).toBe(true);
    db.exec("ROLLBACK");
    expect(tree.hasResourceCreation(s, "provisional")).toBe(false);
  });

  it("does not retain a creation read from a rolled-back transaction when its ID is reused", () => {
    const { db, tree, s } = setup();
    db.exec("BEGIN");
    tree.appendToTimeline(s, created("reused", "Provisional", "example.plugin/provisional"));
    tree.view(s).read({ scope: "timeline" });
    expect(tree.resourceRef("reused", s)).toMatchObject({ sessionId: s });
    db.exec("ROLLBACK");
    expect(tree.resourceRef("reused", s)).toBeNull();
    expect(tree.resourceRef("reused")).toBeNull();
    const committedSession = tree.create("Committed");
    tree.appendToTimeline(committedSession, created("reused", "Committed", "example.plugin/committed"));
    expect(tree.resourceRef("reused")).toEqual({ sessionId: committedSession, id: "reused", kind: "example.plugin/committed" });
  });

  it.each(["sleep", "archive"] as const)("a captured read after %s does not restore resource availability", action => {
    const { tree, s } = setup();
    const creation = tree.appendToTimeline(s, created("resource", "Resource"));
    const captured = tree.view(s);
    captured.read({ scope: "timeline" });
    tree[action](s);
    expect(captured.read({ scope: "timeline" }).map(({ node }) => node.id)).toEqual([creation.id]);
    expect(tree.resourceRef("resource", s)).toBeNull();
    expect(tree.resourceRef("resource")).toBeNull();
  });

  it("preserves unreadable creation payloads for record consumers instead of failing during identity discovery", () => {
    const { tree, s } = setup();
    const payload = { version: 2, identity: { id: "future" } };
    tree.appendToTimeline(s, event("resource_created", payload));
    expect(tree.view(s).read({ scope: "timeline" }).map(({ node }) => node.data)).toEqual([payload]);
  });
});

// The structural index serves timeline reads; it must not retain rolled-back rows or confuse branches sharing a prefix.
describe("Timeline structure index", () => {
  const read = (tree: SessionTree, s: string, query: Parameters<ReturnType<SessionTree["view"]>["read"]>[0]) =>
    tree.view(s).read(query).map(({ node, sequence }) => [node.data, sequence]);

  it("keeps ID lookups inside the captured prefix and merges provisional matches in save order", () => {
    const { db, tree, s } = setup();
    const root = tree.appendToTimeline(s, record("root"));
    const earlier = tree.view(s);
    const side = tree.appendToTimeline(s, record("side"));
    const other = tree.view(s);
    other.index({ scope: "timeline" });
    tree.select(s, root.id);
    db.exec("BEGIN");
    const tip = tree.appendToTimeline(s, record("tip"));
    const ids = [tip.id, side.id, root.id, tip.id];
    expect(earlier.index({ scope: "timeline", ids }).map(n => n.id)).toEqual([root.id]);
    expect(earlier.index({ scope: "session", ids }).map(n => n.id)).toEqual([root.id]);
    expect(read(tree, s, { scope: "timeline", ids })).toEqual([[{ value: "root" }, 1], [{ value: "tip" }, 3]]);
    expect(read(tree, s, { scope: "session", ids, edge: "last", limit: 2 })).toEqual([[{ value: "side" }, 2], [{ value: "tip" }, 3]]);
    expect(() => tree.view(s).index({ scope: "timeline", from: side.id, ids: [] })).toThrow("outside the selected scope");
    expect(tree.view(s).index({ scope: "timeline", before: tip.id, ids }).map(n => n.id)).toEqual([root.id]);
    db.exec("ROLLBACK");
    tree.appendToTimeline(s, record("replacement"));
    expect(tree.view(s).index({ scope: "session", ids: [tip.id] })).toEqual([]);
  });

  it("filters each contract before limiting and merges the transaction tail only once", () => {
    const { db, tree, s } = setup();
    const append = (contract: string, value: string, group = "run") =>
      tree.appendToTimeline(s, { ...event(contract, { value }), group });
    append("test/a", "first");
    append("test/b", "second");
    append("test/a", "third");
    append("test/a", "excluded", "other");
    const query = { scope: "timeline" as const, contracts: ["test/b", "test/a", "test/b"], group: "run", limit: 2 };
    expect(read(tree, s, query)).toEqual([[{ value: "first" }, 1], [{ value: "second" }, 2]]);
    db.exec("BEGIN");
    append("test/b", "tail");
    expect(read(tree, s, { ...query, edge: "last" })).toEqual([[{ value: "third" }, 3], [{ value: "tail" }, 5]]);
    db.exec("ROLLBACK");
  });

  it("reads uncommitted tail rows inside a transaction and forgets them after rollback reuses their position", () => {
    const { db, tree, s } = setup();
    tree.appendToTimeline(s, record("a"));
    tree.appendToTimeline(s, record("b"));
    expect(read(tree, s, { scope: "timeline" })).toEqual([[{ value: "a" }, 1], [{ value: "b" }, 2]]);
    db.exec("BEGIN");
    tree.appendToTimeline(s, record("rolled back"));
    expect(read(tree, s, { scope: "timeline", edge: "last" })).toEqual([[{ value: "rolled back" }, 3]]);
    expect(read(tree, s, { scope: "session" })).toHaveLength(3);
    db.exec("ROLLBACK");
    tree.appendToTimeline(s, record("c"));
    expect(read(tree, s, { scope: "timeline" })).toEqual([[{ value: "a" }, 1], [{ value: "b" }, 2], [{ value: "c" }, 3]]);
    expect(read(tree, s, { scope: "session" })).toEqual([[{ value: "a" }, 1], [{ value: "b" }, 2], [{ value: "c" }, 3]]);
  });

  it("filters contracts per branch after the cursor moves between branches with a shared prefix", () => {
    const { tree, s } = setup();
    const root = tree.appendToTimeline(s, event("example/marker", { value: "root" }));
    tree.appendToTimeline(s, event("example/other", { value: "left" }));
    const left = tree.appendToTimeline(s, event("example/marker", { value: "left" }));
    expect(read(tree, s, { scope: "timeline", contracts: ["example/marker"] })).toEqual([[{ value: "root" }, 1], [{ value: "left" }, 3]]);
    tree.select(s, root.id);
    tree.appendToTimeline(s, event("example/marker", { value: "right" }));
    expect(read(tree, s, { scope: "timeline", contracts: ["example/marker"] })).toEqual([[{ value: "root" }, 1], [{ value: "right" }, 4]]);
    expect(read(tree, s, { scope: "timeline", contracts: ["example/other"] })).toEqual([]);
    tree.select(s, left.id);
    expect(read(tree, s, { scope: "timeline", contracts: ["example/marker", "example/other"], edge: "last" })).toEqual([[{ value: "left" }, 3]]);
    expect(read(tree, s, { scope: "timeline", contracts: ["example/other", "example/marker"] }))
      .toEqual([[{ value: "root" }, 1], [{ value: "left" }, 2], [{ value: "left" }, 3]]);
    expect(read(tree, s, { scope: "session", contracts: ["example/marker"], edge: "last" })).toEqual([[{ value: "right" }, 4]]);
  });

  it("previews empty, branched, rewound, sleeping, and archived sessions without waking them", () => {
    const { tree, s } = setup();
    expect(tree.preview(s)).toEqual({
      sessionId: s, objects: [], recent: [], resourceTitles: {},
      timelineCount: 0, totalCount: 0, branchCount: 0, rewound: false,
    });

    const c1 = tree.appendToTimeline(s, created("r1", "Assistant", "agent"));
    tree.appendToTimeline(s, created("r2", "Workspace", "directory"));
    tree.appendToTimeline(s, event(ResourceRenamed.id, { id: "r2", title: "Asterism" }));
    tree.appendToTimeline(s, attached("r2", "r1"));
    tree.appendToTimeline(s, removed("r2"));
    tree.appendToTimeline(s, event(SessionTitleAssigned.id, { title: "Renamed Session" }));
    const m1 = tree.appendToTimeline(s, record("first"));
    const m2 = tree.appendToTimeline(s, record("second"));
    tree.select(s, m1.id);
    const m3 = tree.appendToTimeline(s, record("branch-two"));

    const activePreview = tree.preview(s, 1);
    expect(activePreview.objects).toEqual([{ id: "r1", kind: "agent", title: "Assistant" }]);
    // Removed resources retain their latest title on the path so recent records can still label them.
    expect(activePreview.resourceTitles).toEqual({ r1: "Assistant", r2: "Asterism" });
    expect(activePreview.recent.map(node => node.id)).toEqual([m3.id]);
    expect(activePreview.timelineCount).toBe(8);
    expect(activePreview.totalCount).toBe(9);
    expect(activePreview.branchCount).toBe(2);
    expect(activePreview.rewound).toBe(false);

    // Selecting an earlier ancestor marks the preview as rewound and hides later descendants.
    tree.select(s, c1.id);
    const rewoundPreview = tree.preview(s);
    expect(rewoundPreview.rewound).toBe(true);
    expect(rewoundPreview.timelineCount).toBe(1);
    expect(rewoundPreview.recent).toEqual([]);
    tree.select(s, null);
    expect(tree.preview(s).rewound).toBe(true);
    expect(tree.preview(s).timelineCount).toBe(0);

    // Sleeping and archived sessions remain readable for preview without altering lifecycle state.
    tree.select(s, m2.id);
    tree.sleep(s);
    expect(tree.lifecycle(s)).toBe("sleeping");
    const sleepingPreview = tree.preview(s);
    expect(sleepingPreview.recent.map(node => node.id)).toEqual([m1.id, m2.id]);
    expect(tree.lifecycle(s)).toBe("sleeping");

    tree.archive(s);
    expect(tree.lifecycle(s)).toBeNull();
    expect(tree.preview(s).recent.map(node => node.id)).toEqual([m1.id, m2.id]);
  });
});

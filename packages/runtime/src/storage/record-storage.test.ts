import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
import type { Json } from "@asterism-app/sdk/contracts";
import type { PluginCurrentDataStorageDeclaration, PluginRecordStorageDeclaration, PluginStorageDeclaration } from "@asterism-app/sdk/runtime";
import { messagingHistoryStorage } from "../../../../packages/builtin/src/storage/messaging.ts";
import { ChatMessageSent } from "../../../../packages/builtin/src/messaging/contract.ts";
import { agentToolHistoryStorage } from "../../../../packages/builtin/src/storage/agent-tool-history.ts";
import { checkpointStorage, pruningStorage } from "../../../../packages/builtin/src/storage/checkpoints.ts";
import { ContextCheckpoint, ContextPruning } from "@asterism-app/builtin-api/contracts";
import { SessionTree } from "../session/tree.ts";
import { openDatabase } from "../runtime/storage.ts";
import { workspaceDatabaseVersion } from "./formats.ts";
import { workspaceStorage } from "./migrations/workspace.ts";
import { pluginStorages } from "./application.ts";
import { listRecoveryPoints, prepareData, recoveryPointDirectory } from "./preparation.ts";

const roots: string[] = [];
function setup() {
  const root = mkdtempSync(join(tmpdir(), "asterism-record-storage-"));
  roots.push(root);
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true }); });

const owner = "test.notes";
const contract = `${owner}/entry`;
const declaration: PluginRecordStorageDeclaration = {
  kind: "records", id: "history", contracts: [contract], version: 2,
  migrations: { 1: (_contract, data) => ({ input: data }) },
};
function prepare(root: string, storage: PluginStorageDeclaration | readonly PluginStorageDeclaration[] | null = declaration, pluginId = owner) {
  const list = storage === null ? [] : Array.isArray(storage) ? storage : [storage];
  return prepareData(root, {
    version: "test", stores: [workspaceStorage(root)], paths: [{ path: "db" }],
    discover: async () => {
      try { return [{ id: pluginId, stores: pluginStorages(root, pluginId, list) }]; }
      catch (error) { return [{ id: pluginId, stores: [], error: (error as Error).message }]; }
    },
  });
}
function add(tree: SessionTree, sessionId: string, data: Json, name = contract, plugin = owner) {
  return tree.appendToTimeline(sessionId, { contract: name, data, source: { plugin, resource: null }, model: null, recipient: null });
}

it("migrates only owned, declared timeline records, keeps session positions, and does not rerun at the same version", async () => {
  const root = setup();
  const before = openDatabase(root);
  const tree = new SessionTree(before), sessionId = tree.create("Notes");
  const old = add(tree, sessionId, { body: "owned" });
  const otherContract = add(tree, sessionId, { body: "different contract" }, `${owner}/other`);
  const otherAuthor = add(tree, sessionId, { body: "different author" }, contract, "test.other");
  tree.select(sessionId, old.id);
  const branch = add(tree, sessionId, { body: "another branch" });
  // Reconstruct the prior physical format with no record-version registry.
  before.exec(`DROP TABLE plugin_record_versions; DROP TABLE plugin_current_data_versions; DROP TABLE plugin_resource_state_versions;
    ALTER TABLE workbench_islands DROP COLUMN focused_island_id; ALTER TABLE workbench_islands DROP COLUMN canvas_visible; PRAGMA user_version = 35;`);
  before.close();

  expect(await prepare(root)).toEqual({ ok: true, plugins: [] });
  const [point] = listRecoveryPoints(root);
  expect(point?.changes).toEqual([{ id: "workspace", from: 35, to: workspaceDatabaseVersion }, { id: `records:${owner}/history`, from: 1, to: 2 }]);
  const snapshotPath = join(recoveryPointDirectory(root, point!.id), "files");
  const snapshot = new DatabaseSync(join(snapshotPath, "db", "workspace.sqlite"), { readOnly: true });
  try { expect(new SessionTree(snapshot).node(sessionId, old.id)).toEqual(old); } finally { snapshot.close(); }
  const after = openDatabase(root);
  try {
    const next = new SessionTree(after);
    expect(next.nodes(sessionId)).toEqual([
      { ...old, data: { input: old.data } }, otherContract, otherAuthor, { ...branch, data: { input: branch.data } },
    ]);
    expect(next.cursor(sessionId)).toBe(branch.id);
  } finally { after.close(); }
  expect(await prepare(root)).toEqual({ ok: true, plugins: [] });
  expect(listRecoveryPoints(root).map(item => item.id)).toEqual([point!.id]);
  expect(await prepare(root, null)).toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("does not declare record storage history") }] });
  expect(await prepare(root)).toEqual({ ok: true, plugins: [] });
  const v3 = { ...declaration, version: 3, migrations: { ...declaration.migrations, 2: (_contract: string, data: Json) => ({ updated: data }) } };
  expect(await prepare(root, v3)).toEqual({ ok: true, plugins: [] });
  expect(listRecoveryPoints(root)[0]?.changes).toEqual([{ id: `records:${owner}/history`, from: 2, to: 3 }]);
});

it("finds unregistered maintenance records under their original names and upgrades summaries before renaming", async () => {
  const root = setup(), builtin = "asterism.builtin";
  const db = openDatabase(root), tree = new SessionTree(db), session = tree.create("Agent");
  const oldName = `${builtin}/agent.context-shake`;
  const prefix = add(tree, session, "Original");
  const sibling = add(tree, session, "Other branch");
  tree.select(session, prefix.id);
  const review = add(tree, session, { reasons: { tool: "Superseded" } }, oldName, builtin);
  const checkpoint = add(tree, session, { summary: "Earlier work", keptFrom: review.id }, `${builtin}/agent.context-summary`, builtin);
  const unrelated = add(tree, session, {}, oldName, "test.other");
  db.close();

  const storage = [checkpointStorage, pruningStorage];
  expect(await prepare(root, storage, builtin)).toEqual({ ok: true, plugins: [] });
  const after = openDatabase(root, { declarations: new Map([[builtin, storage]]), failures: new Map() });
  try {
    expect(new SessionTree(after).nodes(session)).toEqual([
      prefix, sibling, { ...review, contract: ContextPruning.id },
      { ...checkpoint, contract: ContextCheckpoint.id, data: { content: { kind: "summary", text: "Earlier work" }, compactedThrough: prefix.id } },
      unrelated,
    ]);
  } finally { after.close(); }
});

it("renames a registered checkpoint without changing its native payload or reapplying the rename on startup", async () => {
  const root = setup(), builtin = "asterism.builtin", oldName = `${builtin}/agent.context-summary`;
  const db = openDatabase(root, { declarations: new Map([[builtin, [{
    kind: "records", id: "agent-checkpoints", version: 2, contracts: [oldName],
  }]]]), failures: new Map() });
  const tree = new SessionTree(db), session = tree.create("Native");
  const prefix = add(tree, session, "Original");
  const retained = add(tree, session, "Retained");
  const content = { kind: "native", payload: [oldName] };
  const checkpoint = add(tree, session, { content, keptFrom: retained.id }, oldName, builtin);
  db.close();

  expect(await prepare(root, checkpointStorage, builtin)).toEqual({ ok: true, plugins: [] });
  expect(await prepare(root, checkpointStorage, builtin)).toEqual({ ok: true, plugins: [] });
  const after = openDatabase(root, { declarations: new Map([[builtin, [checkpointStorage]]]), failures: new Map() });
  try {
    expect(new SessionTree(after).node(session, checkpoint.id)).toEqual({
      ...checkpoint, contract: ContextCheckpoint.id, data: { content, compactedThrough: prefix.id },
    });
  } finally { after.close(); }
});

it("does not resolve migration references in another session even when the target ID exists", async () => {
  const root = setup(), db = openDatabase(root), tree = new SessionTree(db);
  const other = tree.create("Other");
  add(tree, other, "Other prefix", `${owner}/other`);
  const foreign = add(tree, other, "Other target", `${owner}/other`);
  const local = tree.create("Local");
  const record = add(tree, local, { reference: foreign.id });
  db.close();
  const result = await prepare(root, { ...declaration, migrations: {
    1: (_contract, _data, context) => context.parentId(foreign.id),
  } });
  expect(result).toMatchObject({ plugins: [{ id: owner, error: expect.stringContaining("not in this session") }] });
  const after = openDatabase(root);
  try { expect(new SessionTree(after).node(local, record.id)).toEqual(record); } finally { after.close(); }
});

it("uses the intermediate contract for a payload step between renames and reserves that name to the group", async () => {
  const root = setup(), intermediate = `${owner}/note`, current = `${owner}/message`;
  const db = openDatabase(root), tree = new SessionTree(db), session = tree.create("Notes");
  const entry = add(tree, session, "text");
  db.close();
  const history: PluginRecordStorageDeclaration = {
    ...declaration, version: 4, contracts: [current], migrations: {
      1: { rename: { from: contract, to: intermediate } },
      2: (name, data) => name === intermediate ? { body: data } : data,
      3: { rename: { from: intermediate, to: current } },
    },
  };
  const other = { ...declaration, id: "other", contracts: [intermediate] };
  expect(await prepare(root, [history, other])).toMatchObject({ plugins: [{ id: owner, error: expect.stringContaining("Invalid record contract rename") }] });
  expect(await prepare(root, history)).toEqual({ ok: true, plugins: [] });
  const after = openDatabase(root);
  try { expect(new SessionTree(after).node(session, entry.id)).toEqual({ ...entry, contract: current, data: { body: "text" } }); }
  finally { after.close(); }
});

it("rejects a rename into unrelated existing history before applying any earlier payload changes", async () => {
  const root = setup(), destination = `${owner}/occupied`;
  const db = openDatabase(root), tree = new SessionTree(db), session = tree.create("Conflict");
  const source = add(tree, session, "old"), occupied = add(tree, session, "independent", destination);
  db.close();
  expect(await prepare(root, { ...declaration, version: 3, contracts: [destination],
    migrations: { ...declaration.migrations, 2: { rename: { from: contract, to: destination } } } }))
    .toMatchObject({ plugins: [{ id: owner, error: expect.stringContaining("conflicting existing data") }] });
  const after = openDatabase(root);
  try { expect(new SessionTree(after).nodes(session)).toEqual([source, occupied]); }
  finally { after.close(); }
});

it("prepares text-only sent messages for the current contract without changing their history", async () => {
  const root = setup(), db = openDatabase(root);
  const author = "asterism.builtin";
  const tree = new SessionTree(db), sessionId = tree.create("Messages");
  const message = { id: "msg", sender: { id: "bot", name: "Bot", role: "self" as const }, sentAt: "2026-01-01T00:00:00Z", replyTo: "original" };
  const old = add(tree, sessionId, { ...message, text: "" }, ChatMessageSent.id, author);
  const current = add(tree, sessionId, { ...message, id: "next", parts: [{ kind: "text", text: "current" }] }, ChatMessageSent.id, author);
  db.close();

  expect(await prepare(root, messagingHistoryStorage, author)).toEqual({ ok: true, plugins: [] });
  const after = openDatabase(root);
  try {
    const reopened = new SessionTree(after);
    const [sent, latest] = reopened.nodes(sessionId);
    const converted = { ...message, parts: [{ kind: "text", text: "" }] };
    expect(sent).toEqual({ ...old, data: converted });
    expect(ChatMessageSent.schema.parse(sent!.data)).toEqual(converted);
    expect(latest).toEqual(current);
    expect(reopened.cursor(sessionId)).toBe(current.id);
  } finally { after.close(); }
});

it("prepares interleaved Agent responses without qualifying an orphaned thought from another response or session", async () => {
  const root = setup(), builtin = "asterism.builtin";
  const db = openDatabase(root), tree = new SessionTree(db);
  const first = tree.create("Interrupted"), second = tree.create("Complete");
  const source = { model: "p/m", adapter: "test", scope: "test" };
  const part = (kind: string, responseId: string, ordinal: number, complete: boolean, body: Record<string, Json>) =>
    ({ kind, responseId, ordinal, complete, requestParentId: null, source, continuation: null, ...body });
  function legacy(session: string, block: Json, published = false) {
    return published ? add(tree, session, { input: block, output: null }, `${builtin}/agent.tool-execution`, builtin)
      : add(tree, session, { type: "block", block }, `${builtin}/agent.execution`, builtin);
  }
  const orphan = legacy(first, part("thinking", "one", 0, true, { text: "orphan", summary: "" }));
  const thought = legacy(first, part("thinking", "two", 0, true, { text: "keep with tool", summary: "" }));
  const partial = legacy(first, part("text", "one", 1, false, { text: "partial" }));
  const tool = legacy(first, part("toolcall", "two", 1, false,
    { name: "read", callId: "read", arguments: { path: "note" }, argumentsText: null, outcome: null }), true);
  const other = legacy(second, part("text", "one", 1, true, { text: "different session" }));
  tree.select(first, orphan.id);
  db.close();

  expect(await prepare(root, agentToolHistoryStorage, builtin)).toEqual({ ok: true, plugins: [] });
  const [point] = listRecoveryPoints(root);
  expect(point?.changes).toEqual([{ id: `records:${builtin}/agent-tool-history`, from: 1, to: agentToolHistoryStorage.version }]);
  const prepared = openDatabase(root);
  try {
    const view = new SessionTree(prepared);
    expect(view.nodes(first)).toMatchObject([
      { id: orphan.id, data: { block: { complete: true, phantom: true } } },
      { id: thought.id, data: { block: { complete: true, phantom: false } } },
      { id: partial.id, data: { block: { complete: false, phantom: true } } },
      { id: tool.id, data: { input: { complete: false, phantom: false, input: { kind: "structured", value: { path: "note" } } }, output: null } },
    ]);
    expect(view.nodes(second)).toMatchObject([{ id: other.id, data: { block: { phantom: false } } }]);
    expect(view.cursor(first)).toBe(orphan.id);
  } finally { prepared.close(); }
});

it("rolls back earlier updates and leaves the version unstamped if a later record transform violates content ownership", async () => {
  const root = setup();
  const before = openDatabase(root);
  const tree = new SessionTree(before), sessionId = tree.create("Notes");
  const first = add(tree, sessionId, "first");
  const second = add(tree, sessionId, "second");
  before.close();
  const invalid = { ...declaration, migrations: { 1: (_contract: string, data: Json): Json => data === "first" ? "changed"
    : { "$asterism.content": "3684ddbf-8ef5-4f42-aec5-202eb28fb5db" } } };
  expect(await prepare(root, invalid)).toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("preserve content references") }] });
  const after = openDatabase(root);
  try { expect(new SessionTree(after).nodes(sessionId)).toEqual([first, second]); } finally { after.close(); }
  expect(pluginStorages(root, owner, [declaration])[0]?.inspect()?.change).toMatchObject({ from: 1, to: 2 });
});

it("seeds a new record store before its first write so current records are not mistaken for unversioned history", async () => {
  const root = setup();
  // An interrupted first launch can leave the workspace file present but uninitialized.
  mkdirSync(join(root, "db"));
  new DatabaseSync(join(root, "db", "workspace.sqlite")).close();
  expect(await prepare(root)).toEqual({ ok: true, plugins: [] });
  const db = openDatabase(root, { declarations: new Map([[owner, [declaration]]]), failures: new Map() });
  try {
    const tree = new SessionTree(db), sessionId = tree.create("Fresh");
    add(tree, sessionId, { input: "already current" });
  } finally { db.close(); }
  expect(await prepare(root)).toEqual({ ok: true, plugins: [] });
  expect(listRecoveryPoints(root)).toEqual([]);
});

it("rejects declarations for another plugin's records and overlapping version scopes", () => {
  const root = setup();
  expect(() => pluginStorages(root, owner, [{ ...declaration, contracts: ["test.other/entry"] }])).toThrow("owned contract");
  expect(() => pluginStorages(root, owner, [declaration, { ...declaration, id: "other" }])).toThrow("unique owned contract");
});

it("enforces persisted contract membership across expansion, removal, cross-group moves, and order normalization", async () => {
  const root = setup();
  const secondary = `${owner}/secondary`, legacy = `${owner}/legacy`, fresh = `${owner}/fresh`;
  const initial: PluginRecordStorageDeclaration = {
    kind: "records", id: "history", contracts: [secondary, contract], version: 2,
    migrations: { 1: (_contract, data) => ({ v2: data }) },
  };
  const before = openDatabase(root);
  const tree = new SessionTree(before), sessionId = tree.create("Membership");
  add(tree, sessionId, { body: "first" }, contract);
  add(tree, sessionId, { body: "second" }, secondary);
  const untouchedLegacy = add(tree, sessionId, { body: "unmigrated" }, legacy);
  before.close();

  expect(await prepare(root, initial)).toEqual({ ok: true, plugins: [] });
  // Reordering declared contracts does not trigger a mismatch or rerun.
  expect(await prepare(root, { ...initial, contracts: [contract, secondary] })).toEqual({ ok: true, plugins: [] });

  // Same-version expansion is rejected and leaves unmigrated legacy rows untouched.
  expect(await prepare(root, { ...initial, contracts: [contract, secondary, legacy] }))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("changed contracts at version 2") }] });

  // Same-version removal is rejected.
  expect(await prepare(root, { ...initial, contracts: [contract] }))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("removed registered contracts") }] });

  // Moving a registered contract to another group is rejected before running the new group's migration.
  const moved: PluginRecordStorageDeclaration = {
    kind: "records", id: "moved", contracts: [secondary], version: 2,
    migrations: { 1: (_contract, data) => ({ doubleMigrated: data }) },
  };
  expect(await prepare(root, [moved, { ...initial, contracts: [contract] }]))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("already registered to history") }] });

  // Runtime startup also rejects altered membership if preparation was bypassed.
  expect(() => openDatabase(root, {
    declarations: new Map([[owner, [{ kind: "records", id: "history", version: 2, contracts: [contract] }]]]),
    failures: new Map(),
  })).toThrow("was not prepared");

  // Version-bump expansion rejects contracts that already have unmigrated rows.
  const v3WithLegacy: PluginRecordStorageDeclaration = {
    ...initial, version: 3, contracts: [contract, secondary, legacy],
    migrations: { ...initial.migrations, 2: (_contract, data) => ({ v3: data }) },
  };
  expect(await prepare(root, v3WithLegacy))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("cannot add contracts with existing data") }] });

  // Version-bump expansion accepts brand-new contracts with no existing rows and records the expanded membership.
  const v3WithFresh: PluginRecordStorageDeclaration = {
    ...initial, version: 3, contracts: [contract, secondary, fresh],
    migrations: { ...initial.migrations, 2: (_contract, data) => ({ v3: data }) },
  };
  expect(await prepare(root, v3WithFresh)).toEqual({ ok: true, plugins: [] });
  expect(await prepare(root, { ...v3WithFresh, contracts: [contract, secondary] }))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("removed registered contracts") }] });

  const after = openDatabase(root);
  try {
    expect(new SessionTree(after).node(sessionId, untouchedLegacy.id)).toEqual(untouchedLegacy);
  } finally { after.close(); }
});

it("enforces current-data membership against existing session data and templates while allowing brand-new contracts on upgrade", async () => {
  const root = setup();
  const state = `${owner}/state`, existing = `${owner}/existing`, added = `${owner}/added`;
  const v2: PluginCurrentDataStorageDeclaration = {
    kind: "current-data", id: "state", contracts: [state], version: 2,
    migrations: { 1: entries => entries },
  };
  const db = openDatabase(root);
  const tree = new SessionTree(db), sessionId = tree.create("Current");
  db.prepare("INSERT INTO session_data VALUES (?, ?, ?, ?)").run(sessionId, "", state, JSON.stringify({ step: 1 }));
  db.prepare("INSERT INTO templates (id, title, created_at, data_json, folder_id) VALUES (?, ?, ?, ?, NULL)").run(
    "tpl-1", "Saved", "2026-01-01T00:00:00Z",
    JSON.stringify({ objects: [{ id: "o1", kind: "Item", title: "Item", current: [{ contract: existing, data: { old: true } }] }], links: [], views: [] }),
  );
  db.close();

  expect(await prepare(root, v2)).toEqual({ ok: true, plugins: [] });
  // Cannot adopt a contract that already exists in a saved template when bumping versions.
  const v3WithExisting: PluginCurrentDataStorageDeclaration = {
    ...v2, version: 3, contracts: [state, existing], migrations: { ...v2.migrations, 2: entries => entries },
  };
  expect(await prepare(root, v3WithExisting))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("cannot add contracts with existing data") }] });
  // Can introduce a brand-new contract with no session or template data on upgrade.
  const v3: PluginCurrentDataStorageDeclaration = {
    ...v2, version: 3, contracts: [state, added],
    migrations: { ...v2.migrations, 2: entries => [...entries, { contract: added, data: { enabled: true } }] },
  };
  expect(await prepare(root, v3)).toEqual({ ok: true, plugins: [] });
  expect(await prepare(root, { ...v3, contracts: [state] }))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("removed registered contracts") }] });
});

it("upgrades format 39 version tables and baselines legacy null membership on first startup", async () => {
  const root = setup();
  const db = openDatabase(root);
  db.exec(`ALTER TABLE plugin_record_versions DROP COLUMN contracts_json;
    ALTER TABLE plugin_current_data_versions DROP COLUMN contracts_json;
    DROP TABLE plugin_resource_state_versions;
    ALTER TABLE workbench_islands DROP COLUMN canvas_visible;
    INSERT INTO plugin_record_versions (plugin_id, storage_id, version) VALUES ('${owner}', 'history', 2);
    PRAGMA user_version = 39;`);
  db.close();

  expect(await prepare(root, declaration)).toEqual({ ok: true, plugins: [] });
  const reopened = openDatabase(root, {
    declarations: new Map([[owner, [{ kind: "records", id: "history", version: 2, contracts: [contract] }]]]),
    failures: new Map(),
  });
  try {
    expect(reopened.prepare("SELECT version, contracts_json FROM plugin_record_versions WHERE plugin_id = ? AND storage_id = ?")
      .get(owner, "history")).toEqual({ version: 2, contracts_json: JSON.stringify([contract]) });
  } finally { reopened.close(); }

  // Once baselined, subsequent same-version expansion is rejected.
  expect(await prepare(root, { ...declaration, contracts: [contract, `${owner}/extra`] }))
    .toMatchObject({ ok: true, plugins: [{ id: owner, error: expect.stringContaining("changed contracts at version 2") }] });
});

it("resolves v9 recall positions in session order, counting neither sender markup nor FileRef descriptions as stored parts", async () => {
  const root = setup(), builtin = "asterism.builtin";
  const previous = { ...agentToolHistoryStorage, version: 9 };
  const db = openDatabase(root, { declarations: new Map([[builtin, [previous]]]), failures: new Map() });
  const tree = new SessionTree(db), session = tree.create("Local"), other = tree.create("Other");
  add(tree, other, "Unrelated");
  add(tree, session, "Another writer");
  const attachment = { kind: "file", mediaType: "image/png", file: { "$asterism.content": "3684ddbf-8ef5-4f42-aec5-202eb28fb5db" },
    ref: { source: { sessionId: session, id: "dir", kind: "asterism.builtin/directory" }, locator: { path: "a.png" } } };
  add(tree, session, { sender: { kind: "agent" }, parts: [attachment, { kind: "text", text: "Repeat" }, attachment] },
    `${builtin}/agent.input-message`, builtin);
  const implementation = { id: `${builtin}/agent.attachment-recall` };
  const input = (ref: string) => ({ kind: "toolcall", name: "context_recall", invocation: { implementation },
    input: { kind: "structured", value: { ref } } });
  const recall = add(tree, session, { input: input("A2.6"), output: {
    kind: "succeeded", implementation, data: { ref: "A2.6", attachment },
    model: [{ kind: "text", text: '<recalled-attachment ref="A2.6"/>' }, attachment],
  } }, `${builtin}/agent.tool-execution`, builtin);
  const pending = add(tree, session, { type: "block", block: input("A3.2") }, `${builtin}/agent.execution`, builtin);
  const rejected = add(tree, session, {
    input: { ...input("A2.6"), input: { kind: "structured", value: { ref: "A2.6", extra: attachment.file } } },
    output: { kind: "rejected", data: null, error: { code: "invalid_arguments", message: "Unexpected extra field." },
      model: [{ kind: "text", text: "Unexpected extra field." }] },
  }, `${builtin}/agent.tool-execution`, builtin);
  const unrelated = add(tree, session, { type: "block", block: {
    ...input("A2.6"), invocation: { implementation: { id: "other/recall" } },
  } }, `${builtin}/agent.execution`, builtin);
  db.close();

  expect(await prepare(root, agentToolHistoryStorage, builtin)).toEqual({ ok: true, plugins: [] });
  const prepared = openDatabase(root);
  try {
    const view = new SessionTree(prepared);
    expect(view.node(session, recall.id)?.data).toMatchObject({
      input: { input: { value: { record: 2, part: 3 } } },
      output: { data: { record: 2, part: 3, attachment },
        model: [{ text: '<recalled-attachment record="2" part="3"/>' }, attachment] },
    });
    expect(view.node(session, pending.id)?.data).toMatchObject({ block: { input: { value: { record: 3, part: 2 } } } });
    expect(view.node(session, rejected.id)?.data).toEqual(rejected.data);
    expect(view.node(session, unrelated.id)?.data).toEqual(unrelated.data);
  } finally { prepared.close(); }
});

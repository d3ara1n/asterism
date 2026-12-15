import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ResourceCreated, type ContentRef, type Json } from "@asterism-app/sdk/contracts";
import type { PluginResourceStateStorageDeclaration } from "@asterism-app/sdk/runtime";
import { openDatabase } from "../../runtime/storage.ts";
import { SessionDataStore } from "../../session/data.ts";
import { SessionTree } from "../../session/tree.ts";
import { pluginStorages } from "../application.ts";
import { prepareData } from "../preparation.ts";
import { resourceStateStorage } from "../resource-state-storage.ts";
import { serializeContracts, storageMembership } from "../workspace-plugin-storage.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function createRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "asterism-resource-state-mig-"));
  roots.push(root);
  return root;
}

const pluginId = "test.resstate";
const resourceKind = `${pluginId}/doc`;
const contractA = `${pluginId}/doc.alpha`;
const contractB = `${pluginId}/doc.beta`;

function makeRef(id: string): ContentRef {
  return { "$asterism.content": id };
}

function seedContent(db: ReturnType<typeof openDatabase>, id: string): ContentRef {
  db.prepare("INSERT OR IGNORE INTO contents (id, digest, size) VALUES (?, ?, ?)").run(id, `digest-${id}`, 10);
  return makeRef(id);
}

function insertTemplate(
  db: ReturnType<typeof openDatabase>,
  id: string,
  objects: readonly { id: string; kind: string; title: string; data: Json; current: { contract: string; data: Json }[] }[],
  contentIds: readonly string[] = [],
): void {
  db.prepare("INSERT INTO templates (id, title, created_at, data_json, folder_id) VALUES (?, ?, ?, ?, NULL)").run(
    id, `Template ${id}`, new Date().toISOString(),
    JSON.stringify({ objects, links: [], views: [], islands: [], focusedObjectId: null, canvasVisible: true }),
  );
  for (const contentId of contentIds) {
    db.prepare("INSERT INTO template_content_roots (template_id, content_id) VALUES (?, ?)").run(id, contentId);
  }
}

function runPrepare(root: string, declaration: PluginResourceStateStorageDeclaration) {
  return prepareData(root, {
    version: "test",
    paths: [{ path: "db" }],
    stores: [],
    discover: async () => [{ id: pluginId, stores: pluginStorages(root, pluginId, [declaration]) }],
  });
}

describe("plugin resource-state storage migrations", () => {
  it("transfers and drops content references across session data, creation records, and templates while rejecting new references", async () => {
    const root = createRoot();
    const db = openDatabase(root);
    const tree = new SessionTree(db);
    const data = new SessionDataStore(db);
    const sessionId = tree.create("Content transfer");

    const refMovedToData = seedContent(db, randomUUID());
    const refMovedToCurrent = seedContent(db, randomUUID());
    const refDropped = seedContent(db, randomUUID());
    const refSharedOther = seedContent(db, randomUUID());

    const createdNode = tree.appendToTimeline(sessionId, {
      contract: ResourceCreated.id,
      data: { id: "doc-1", type: resourceKind, title: "Doc", data: { kept: refMovedToCurrent, drop: refDropped } },
      source: null, model: null, recipient: null,
    });
    db.prepare("INSERT INTO content_roots VALUES (?, ?, 'record', ?, ?)").run(sessionId, "doc-1", createdNode.id, refMovedToCurrent["$asterism.content"]);
    db.prepare("INSERT INTO content_roots VALUES (?, ?, 'record', ?, ?)").run(sessionId, "doc-1", createdNode.id, refDropped["$asterism.content"]);

    data.set(sessionId, "doc-1", contractA, { file: refMovedToData });
    db.prepare("INSERT INTO content_roots VALUES (?, ?, 'data', ?, ?)").run(sessionId, "doc-1", contractA, refMovedToData["$asterism.content"]);

    db.prepare("DELETE FROM templates").run();
    const tplId = randomUUID();
    insertTemplate(db, tplId, [
      {
        id: "tpl-doc", kind: resourceKind, title: "Doc",
        data: { kept: refMovedToCurrent, drop: refDropped },
        // Deliberately unsorted to verify template current entries are sorted by contract.
        current: [
          { contract: contractB, data: { tag: "b" } },
          { contract: contractA, data: { file: refMovedToData } },
        ],
      },
      {
        id: "tpl-other", kind: `${pluginId}/other`, title: "Other",
        data: { shared: refSharedOther },
        current: [],
      },
    ], [
      refMovedToData["$asterism.content"],
      refMovedToCurrent["$asterism.content"],
      refDropped["$asterism.content"],
      refSharedOther["$asterism.content"],
    ]);
    db.close();

    // Introducing a brand-new content reference is rejected for both session objects and templates.
    const forbiddenRef = makeRef(randomUUID());
    const badSession = await runPrepare(root, {
      kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA, contractB], version: 2,
      migrations: {
        1: (input, scope) => scope === "object"
          ? { data: { injected: forbiddenRef }, current: input.current }
          : input,
      },
    });
    expect(badSession).toMatchObject({
      ok: true,
      plugins: [{ id: pluginId, error: expect.stringContaining("cannot introduce content references") }],
    });

    const badTemplate = await runPrepare(root, {
      kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA, contractB], version: 2,
      migrations: {
        1: (input, scope) => scope === "template"
          ? { data: input.data, current: [{ contract: contractA, data: { injected: forbiddenRef } }] }
          : input,
      },
    });
    expect(badTemplate).toMatchObject({
      ok: true,
      plugins: [{ id: pluginId, error: expect.stringContaining("cannot introduce content references") }],
    });

    // Valid transfer: move refMovedToData into data, move refMovedToCurrent into contractB, and drop refDropped.
    const seenTemplateOrders: string[][] = [];
    const ok = await runPrepare(root, {
      kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA, contractB], version: 2,
      migrations: {
        1: (input, scope) => {
          if (scope === "template") seenTemplateOrders.push(input.current.map(entry => entry.contract));
          const oldData = input.data as { kept: ContentRef; drop: ContentRef };
          const alpha = input.current.find(entry => entry.contract === contractA)?.data as { file: ContentRef } | undefined;
          return {
            data: { primary: alpha?.file ?? null },
            current: [{ contract: contractB, data: { secondary: oldData.kept } }],
          };
        },
      },
    });
    expect(ok).toEqual({ ok: true, plugins: [] });
    expect(seenTemplateOrders).toEqual([[contractA, contractB]]);

    const after = openDatabase(root);
    try {
      const recordRoots = after.prepare("SELECT root_id, content_id FROM content_roots WHERE session_id = ? AND object_id = ? AND kind = 'record'")
        .all(sessionId, "doc-1");
      expect(recordRoots).toEqual([{ root_id: createdNode.id, content_id: refMovedToData["$asterism.content"] }]);

      const dataRoots = after.prepare("SELECT root_id, content_id FROM content_roots WHERE session_id = ? AND object_id = ? AND kind = 'data'")
        .all(sessionId, "doc-1");
      expect(dataRoots).toEqual([{ root_id: contractB, content_id: refMovedToCurrent["$asterism.content"] }]);

      const tplRoots = after.prepare("SELECT content_id FROM template_content_roots WHERE template_id = ? ORDER BY content_id")
        .all(tplId).map(row => row.content_id);
      expect(tplRoots).toEqual([
        refMovedToData["$asterism.content"],
        refMovedToCurrent["$asterism.content"],
        refSharedOther["$asterism.content"],
      ].sort());
    } finally { after.close(); }
  });

  it("rejects undeclared or duplicate contracts in migration output", async () => {
    const root = createRoot();
    const db = openDatabase(root);
    const tree = new SessionTree(db);
    const sessionId = tree.create("Contracts");
    tree.appendToTimeline(sessionId, {
      contract: ResourceCreated.id,
      data: { id: "doc-1", type: resourceKind, title: "Doc", data: { v: 1 } },
      source: null, model: null, recipient: null,
    });
    db.close();

    const undeclared = await runPrepare(root, {
      kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA], version: 2,
      migrations: {
        1: input => ({ data: input.data, current: [{ contract: `${pluginId}/undeclared`, data: {} }] }),
      },
    });
    expect(undeclared).toMatchObject({
      ok: true,
      plugins: [{ id: pluginId, error: expect.stringContaining("Expected a unique declared contract") }],
    });

    const duplicate = await runPrepare(root, {
      kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA], version: 2,
      migrations: {
        1: input => ({
          data: input.data,
          current: [
            { contract: contractA, data: { n: 1 } },
            { contract: contractA, data: { n: 2 } },
          ],
        }),
      },
    });
    expect(duplicate).toMatchObject({
      ok: true,
      plugins: [{ id: pluginId, error: expect.stringContaining("Expected a unique declared contract") }],
    });
  });

  it("paginates past 128 session resources and 128 templates across multi-step migrations (1 -> 2 -> 3)", async () => {
    const root = createRoot();
    const db = openDatabase(root);
    const tree = new SessionTree(db);
    const data = new SessionDataStore(db);
    const sessionId = tree.create("Paginated");
    const count = 135;

    for (let i = 0; i < count; i++) {
      const id = `doc-${String(i).padStart(3, "0")}`;
      tree.appendToTimeline(sessionId, {
        contract: ResourceCreated.id,
        data: { id, type: resourceKind, title: id, data: { step: 1, index: i } },
        source: null, model: null, recipient: null,
      });
      data.set(sessionId, id, contractA, { v: i });
    }
    db.prepare("DELETE FROM templates").run();
    for (let i = 0; i < count; i++) {
      const tplId = `tpl-${String(i).padStart(3, "0")}`;
      insertTemplate(db, tplId, [{
        id: `obj-${i}`, kind: resourceKind, title: tplId,
        data: { step: 1, index: i },
        current: [{ contract: contractA, data: { v: i } }],
      }]);
    }
    db.close();

    const result = await runPrepare(root, {
      kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA, contractB], version: 3,
      migrations: {
        1: input => {
          const prev = input.data as { step: number; index: number };
          const alpha = input.current.find(entry => entry.contract === contractA)?.data as { v: number };
          return {
            data: { step: 2, index: prev.index },
            current: [{ contract: contractB, data: { v: alpha.v + 10 } }],
          };
        },
        2: input => {
          const prev = input.data as { step: number; index: number };
          const beta = input.current.find(entry => entry.contract === contractB)?.data as { v: number };
          return {
            data: { step: 3, index: prev.index, sum: beta.v },
            current: [],
          };
        },
      },
    });
    expect(result).toEqual({ ok: true, plugins: [] });

    const after = openDatabase(root);
    try {
      const nodes = after.prepare("SELECT payload FROM session_nodes WHERE contract = 'resource_created' ORDER BY seq")
        .all() as { payload: string }[];
      expect(nodes).toHaveLength(count);
      const firstNode = JSON.parse(nodes[0]!.payload).data.data;
      const lastNode = JSON.parse(nodes[count - 1]!.payload).data.data;
      expect(firstNode).toEqual({ step: 3, index: 0, sum: 10 });
      expect(lastNode).toEqual({ step: 3, index: count - 1, sum: count - 1 + 10 });
      expect(after.prepare("SELECT COUNT(*) AS c FROM session_data").get()).toEqual({ c: 0 });

      const templates = after.prepare("SELECT id, data_json FROM templates ORDER BY id")
        .all() as { id: string; data_json: string }[];
      expect(templates).toHaveLength(count);
      expect(JSON.parse(templates[0]!.data_json).objects[0]).toMatchObject({
        data: { step: 3, index: 0, sum: 10 }, current: [],
      });
      expect(JSON.parse(templates[count - 1]!.data_json).objects[0]).toMatchObject({
        data: { step: 3, index: count - 1, sum: count - 1 + 10 }, current: [],
      });

      const versionRow = after.prepare("SELECT version FROM plugin_resource_state_versions WHERE plugin_id = ? AND storage_id = ?")
        .get(pluginId, "docs");
      expect(versionRow).toEqual({ version: 3 });
    } finally { after.close(); }
  });

  it("rolls back all writes atomically when a later migration step fails mid-transaction", async () => {
    const root = createRoot();
    const db = openDatabase(root);
    const tree = new SessionTree(db);
    const data = new SessionDataStore(db);
    const sessionId = tree.create("Rollback");

    const createdNode = tree.appendToTimeline(sessionId, {
      contract: ResourceCreated.id,
      data: { id: "doc-1", type: resourceKind, title: "Doc", data: { rev: 1 } },
      source: null, model: null, recipient: null,
    });
    data.set(sessionId, "doc-1", contractA, { text: "initial" });
    db.prepare("DELETE FROM templates").run();
    const tplId = randomUUID();
    insertTemplate(db, tplId, [{
      id: "tpl-doc", kind: resourceKind, title: "Doc",
      data: { rev: 1 },
      current: [{ contract: contractA, data: { text: "initial" } }],
    }]);
    db.close();

    const failed = await runPrepare(root, {
      kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA], version: 3,
      migrations: {
        1: () => ({ data: { rev: 2 }, current: [{ contract: contractA, data: { text: "step-1" } }] }),
        2: (_input, scope) => {
          if (scope === "template") throw new Error("boom in step 2");
          return { data: { rev: 3 }, current: [] };
        },
      },
    });
    expect(failed).toMatchObject({
      ok: true,
      plugins: [{ id: pluginId, error: expect.stringContaining("boom in step 2") }],
    });

    const after = openDatabase(root);
    try {
      expect(new SessionTree(after).node(sessionId, createdNode.id).data).toEqual({
        id: "doc-1", type: resourceKind, title: "Doc", data: { rev: 1 },
      });
      expect(new SessionDataStore(after).entries(sessionId, "doc-1")).toEqual([
        { contract: contractA, data: { text: "initial" } },
      ]);
      const tpl = JSON.parse(String(after.prepare("SELECT data_json FROM templates WHERE id = ?").get(tplId)!.data_json));
      expect(tpl.objects[0]).toMatchObject({
        data: { rev: 1 },
        current: [{ contract: contractA, data: { text: "initial" } }],
      });
      expect(after.prepare("SELECT version FROM plugin_resource_state_versions WHERE plugin_id = ? AND storage_id = ?")
        .get(pluginId, "docs")).toBeUndefined();
    } finally { after.close(); }
  });

  it("aligns resourceStateStorage.hasRows with resource-scoped queries so orphaned session_data rows do not mismatch", () => {
    const root = createRoot();
    const db = openDatabase(root);
    try {
      const tree = new SessionTree(db);
      const data = new SessionDataStore(db);
      const sessionId = tree.create("Orphaned");
      // Orphaned session_data row with no matching resource_created node of resourceKind.
      data.set(sessionId, "other-object", contractA, { stray: true });
      db.prepare("DELETE FROM templates").run();
      insertTemplate(db, randomUUID(), [{
        id: "other-tpl-obj", kind: `${pluginId}/unrelated`, title: "Other",
        data: {}, current: [{ contract: contractA, data: { stray: true } }],
      }]);

      const fullScope = serializeContracts(storageMembership({
        kind: "resource-state", id: "docs", resource: resourceKind, contracts: [contractA], version: 2,
      }));
      expect(resourceStateStorage.hasRows(db, pluginId, fullScope)).toBe(false);

      // Added-contract-only scope (no resource: entry) still detects existing contract rows.
      const addedContractScope = serializeContracts([`data:${contractA}`]);
      expect(resourceStateStorage.hasRows(db, pluginId, addedContractScope)).toBe(true);

      // Once a matching resource exists, fullScope reports rows present.
      tree.appendToTimeline(sessionId, {
        contract: ResourceCreated.id,
        data: { id: "doc-1", type: resourceKind, title: "Doc", data: {} },
        source: null, model: null, recipient: null,
      });
      expect(resourceStateStorage.hasRows(db, pluginId, fullScope)).toBe(true);
    } finally { db.close(); }
  });
});

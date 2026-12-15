import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ResourceCreated } from "@asterism-app/sdk/contracts";
import { openDatabase } from "@asterism-app/runtime/runtime/storage.ts";
import { SessionDataStore } from "@asterism-app/runtime/session/data.ts";
import { SessionTree } from "@asterism-app/runtime/session/tree.ts";
import { applicationDataPaths, hostStorages, pluginStorages } from "@asterism-app/runtime/storage/application.ts";
import { prepareData } from "@asterism-app/runtime/storage/preparation.ts";
import { noteStorage } from "./note.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("note resource-state storage migration", () => {
  it("moves legacy note.content into creation state across sessions and templates and removes note.content completely", async () => {
    const root = mkdtempSync(join(tmpdir(), "asterism-note-migration-"));
    roots.push(root);

    const db = openDatabase(root);
    const tree = new SessionTree(db);
    const data = new SessionDataStore(db);
    const sessionId = tree.create("Legacy session");
    const createdNode = tree.appendToTimeline(sessionId, {
      contract: ResourceCreated.id,
      data: { id: "note-1", type: "asterism.builtin/note", title: "Spec", data: {} },
      source: null, model: null, recipient: null,
    });
    const emptyNoteNode = tree.appendToTimeline(sessionId, {
      contract: ResourceCreated.id,
      data: { id: "note-2", type: "asterism.builtin/note", title: "Empty", data: {} },
      source: null, model: null, recipient: null,
    });
    data.set(sessionId, "note-1", "asterism.builtin/note.content", { text: "Migrated session note" });

    // Legacy template storing note body in current-data.
    db.prepare("DELETE FROM templates").run();
    const templateId = "11111111-1111-4111-8111-111111111111";
    db.prepare("INSERT INTO templates (id, title, created_at, data_json, folder_id) VALUES (?, ?, ?, ?, NULL)").run(
      templateId, "Legacy Template", new Date().toISOString(), JSON.stringify({
        objects: [
          { id: "tpl-note", kind: "asterism.builtin/note", title: "Checklist", data: {},
            current: [{ contract: "asterism.builtin/note.content", data: { text: "Migrated template note" } }] },
          { id: "tpl-other", kind: "asterism.builtin/agent", title: "Agent", data: {},
            current: [{ contract: "asterism.builtin/agent.selection", data: { selection: { agent: "worker", model: null, thinking: null } } }] },
        ],
        links: [], views: [], islands: [], focusedObjectId: null,
      }),
    );

    // Simulate pre-v41 workspace before plugin_resource_state_versions and canvas_visible existed.
    db.exec("DROP TABLE plugin_resource_state_versions; ALTER TABLE workbench_islands DROP COLUMN canvas_visible; PRAGMA user_version = 40;");
    db.close();

    const runPrepare = () => prepareData(root, {
      version: "0.1.0",
      paths: applicationDataPaths,
      stores: hostStorages(root),
      discover: async () => [{ id: "asterism.builtin", stores: pluginStorages(root, "asterism.builtin", [noteStorage]) }],
    });

    expect(await runPrepare()).toEqual({ ok: true, plugins: [] });

    const reopened = openDatabase(root, {
      declarations: new Map([["asterism.builtin", [{
        kind: "resource-state", id: noteStorage.id, resource: noteStorage.resource,
        version: noteStorage.version, contracts: [...noteStorage.contracts],
      }]]]),
      failures: new Map(),
    });
    try {
      const nextTree = new SessionTree(reopened);
      expect(nextTree.node(sessionId, createdNode.id).data).toEqual({
        id: "note-1", type: "asterism.builtin/note", title: "Spec", data: { text: "Migrated session note" },
      });
      expect(nextTree.node(sessionId, emptyNoteNode.id).data).toEqual({
        id: "note-2", type: "asterism.builtin/note", title: "Empty", data: { text: "" },
      });
      // Legacy note.content is completely gone from session_data.
      expect(reopened.prepare("SELECT * FROM session_data WHERE contract_id = ?").all("asterism.builtin/note.content")).toEqual([]);

      // Legacy template moved note.content into object.data and emptied object.current without touching other resources.
      const templateRow = reopened.prepare("SELECT data_json FROM templates WHERE id = ?").get(templateId) as { data_json: string };
      const migratedTemplate = JSON.parse(templateRow.data_json) as { objects: { id: string; data: unknown; current: unknown[] }[] };
      expect(migratedTemplate.objects).toEqual([
        expect.objectContaining({ id: "tpl-note", data: { text: "Migrated template note" }, current: [] }),
        expect.objectContaining({
          id: "tpl-other", data: {},
          current: [{ contract: "asterism.builtin/agent.selection", data: { selection: { agent: "worker", model: null, thinking: null } } }],
        }),
      ]);
    } finally { reopened.close(); }

    // Second preparation pass is a no-op.
    expect(await runPrepare()).toEqual({ ok: true, plugins: [] });
  });

  it("rejects overlapping current-data contracts between current-data and resource-state groups", () => {
    const root = mkdtempSync(join(tmpdir(), "asterism-note-overlap-"));
    roots.push(root);
    expect(() => pluginStorages(root, "asterism.builtin", [
      noteStorage,
      { kind: "current-data", id: "other", contracts: ["asterism.builtin/note.content"], version: 1, migrations: {} },
    ])).toThrow("already declared by");
  });
});

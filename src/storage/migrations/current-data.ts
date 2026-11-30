import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import type { CurrentDataMigrationEntry, CurrentDataMigrationScope, PluginCurrentDataMigration, PluginCurrentDataStorageDeclaration } from "@asterism-app/sdk/runtime";
import type { TemplateData } from "../../shared/templates.ts";
import { contentReferences } from "../content-references.ts";
import { currentDataMatches, currentDataStorage, templateCurrentDataMatches } from "../current-data-storage.ts";
import { migrationError, workspacePluginMigration } from "./workspace-plugin.ts";

const outputSchema = z.array(z.strictObject({ contract: z.string(), data: jsonSchema }));
const referenceIds = (data: Json) => new Set(contentReferences(data).map(ref => ref["$asterism.content"]));

/** A conversion may redistribute or drop existing content within a scope, not introduce new references. */
function convert(entries: CurrentDataMigrationEntry[], scope: CurrentDataMigrationScope, contracts: ReadonlySet<string>,
  step: PluginCurrentDataMigration): CurrentDataMigrationEntry[] | null {
  const before = JSON.stringify(entries), refs = referenceIds(entries.map(entry => entry.data));
  const output = outputSchema.parse(step(structuredClone(entries), scope));
  const seen = new Set<string>();
  for (const entry of output) {
    if (!contracts.has(entry.contract) || seen.has(entry.contract))
      throw new Error(`Expected a unique declared contract: ${entry.contract}.`);
    seen.add(entry.contract);
    for (const ref of referenceIds(entry.data)) if (!refs.has(ref))
      throw new Error("Current-data migrations cannot introduce content references.");
  }
  return JSON.stringify(output) === before ? null : output;
}

function migrateSessionData(db: DatabaseSync, scope: string, contracts: ReadonlySet<string>, id: string, step: PluginCurrentDataMigration): void {
  const scopes = db.prepare(`SELECT DISTINCT session_id, object_id FROM session_data
    WHERE (session_id, object_id) > (?, ?) AND ${currentDataMatches} ORDER BY session_id, object_id LIMIT 128`);
  const read = db.prepare(`SELECT contract_id AS contract, data_json FROM session_data
    WHERE session_id = ? AND object_id = ? AND ${currentDataMatches} ORDER BY contract_id`);
  const remove = db.prepare(`DELETE FROM session_data WHERE session_id = ? AND object_id = ? AND ${currentDataMatches}`);
  const removeRoots = db.prepare(`DELETE FROM content_roots WHERE session_id = ? AND object_id = ? AND kind = 'data'
    AND root_id IN (SELECT value FROM json_each(?))`);
  const add = db.prepare("INSERT INTO session_data VALUES (?, ?, ?, ?)");
  const addRoot = db.prepare("INSERT INTO content_roots VALUES (?, ?, 'data', ?, ?)");
  let after = { session_id: "", object_id: "" };
  for (;;) {
    // Materialize at most one keyset batch before modifying the table being scanned.
    const batch = scopes.all(after.session_id, after.object_id, scope) as { session_id: string; object_id: string }[];
    if (!batch.length) return;
    for (const { session_id: sessionId, object_id: objectId } of batch) {
      try {
        const rows = read.all(sessionId, objectId, scope) as { contract: string; data_json: string }[];
        const entries = rows.map(row => ({ contract: row.contract, data: jsonSchema.parse(JSON.parse(row.data_json)) }));
        const next = convert(entries, objectId ? "object" : "session", contracts, step);
        if (!next) continue;
        remove.run(sessionId, objectId, scope);
        removeRoots.run(sessionId, objectId, scope);
        for (const { contract, data } of next) {
          add.run(sessionId, objectId, contract, JSON.stringify(data));
          for (const ref of referenceIds(data)) addRoot.run(sessionId, objectId, contract, ref);
        }
      } catch (error) { throw migrationError(id, objectId ? `object ${objectId} in session ${sessionId}` : `session ${sessionId}`, error); }
    }
    after = batch.at(-1)!;
  }
}

function migrateTemplates(db: DatabaseSync, scope: string, contracts: ReadonlySet<string>, id: string, step: PluginCurrentDataMigration): void {
  const read = db.prepare(`SELECT id, data_json FROM templates WHERE id > ? AND ${templateCurrentDataMatches} ORDER BY id LIMIT 128`);
  const write = db.prepare("UPDATE templates SET data_json = ? WHERE id = ?");
  const removeRoot = db.prepare("DELETE FROM template_content_roots WHERE template_id = ? AND content_id = ?");
  let after = "";
  for (;;) {
    const batch = read.all(after, scope) as { id: string; data_json: string }[];
    if (!batch.length) return;
    for (const row of batch) {
      try {
        const template = JSON.parse(row.data_json) as TemplateData;
        const refs = referenceIds(template);
        let changed = false;
        for (const object of template.objects) {
          const entries = object.current.filter(entry => contracts.has(entry.contract));
          if (!entries.length) continue;
          const next = convert(entries, "template", contracts, step);
          if (!next) continue;
          object.current = [...object.current.filter(entry => !contracts.has(entry.contract)), ...next];
          changed = true;
        }
        if (!changed) continue;
        write.run(JSON.stringify(template), row.id);
        const retained = referenceIds(template);
        // Template roots are shared by the whole snapshot, including other contracts and creation data.
        for (const ref of refs) if (!retained.has(ref)) removeRoot.run(row.id, ref);
      } catch (error) { throw migrationError(id, `template ${row.id}`, error); }
    }
    after = batch.at(-1)!.id;
  }
}

export function pluginCurrentDataStorage(root: string, pluginId: string, declaration: PluginCurrentDataStorageDeclaration) {
  const contracts = new Set(declaration.contracts);
  return workspacePluginMigration(root, pluginId, currentDataStorage, declaration, step => typeof step === "function",
    (db, scope, id, step) => {
      migrateSessionData(db, scope, contracts, id, step);
      migrateTemplates(db, scope, contracts, id, step);
    });
}

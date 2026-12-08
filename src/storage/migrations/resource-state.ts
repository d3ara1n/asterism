import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import type {
  CurrentDataMigrationEntry, PluginResourceStateMigration, PluginResourceStateStorageDeclaration,
  ResourceStateMigrationInput, ResourceStateMigrationScope,
} from "@asterism-app/sdk/runtime";
import type { TemplateData } from "../../shared/templates.ts";
import { contentReferences } from "../content-references.ts";
import { currentDataMatches } from "../current-data-storage.ts";
import { resourceStateStorage } from "../resource-state-storage.ts";
import { migrationError, workspacePluginMigration } from "./workspace-plugin.ts";

const outputSchema = z.strictObject({
  data: jsonSchema,
  current: z.array(z.strictObject({ contract: z.string(), data: jsonSchema })),
});
const referenceIds = (data: Json) => new Set(contentReferences(data).map(ref => ref["$asterism.content"]));

/** A conversion may redistribute or drop existing content within a resource object, not introduce new references. */
function convert(
  input: ResourceStateMigrationInput,
  scope: ResourceStateMigrationScope,
  contracts: ReadonlySet<string>,
  step: PluginResourceStateMigration,
): { data: Json; current: CurrentDataMigrationEntry[]; dataChanged: boolean; currentChanged: boolean } | null {
  const beforeData = JSON.stringify(input.data);
  const beforeCurrent = JSON.stringify(input.current);
  const refs = referenceIds([input.data, ...input.current.map(entry => entry.data)]);
  const output = outputSchema.parse(step(structuredClone(input), scope));
  const seen = new Set<string>();
  for (const ref of referenceIds(output.data)) {
    if (!refs.has(ref)) throw new Error("Resource-state migrations cannot introduce content references.");
  }
  for (const entry of output.current) {
    if (!contracts.has(entry.contract) || seen.has(entry.contract))
      throw new Error(`Expected a unique declared contract: ${entry.contract}.`);
    seen.add(entry.contract);
    for (const ref of referenceIds(entry.data)) {
      if (!refs.has(ref)) throw new Error("Resource-state migrations cannot introduce content references.");
    }
  }
  const dataChanged = JSON.stringify(output.data) !== beforeData;
  const currentChanged = JSON.stringify(output.current) !== beforeCurrent;
  return dataChanged || currentChanged ? { ...output, dataChanged, currentChanged } : null;
}

type CreatedRow = { seq: number; id: string; session_id: string; payload: string };
type CreatedPayload = { data: { id: string; type: string; title: string; data: Json }; [key: string]: unknown };

function migrateSessionResources(
  db: DatabaseSync,
  resource: string,
  contracts: ReadonlySet<string>,
  contractScope: string,
  id: string,
  step: PluginResourceStateMigration,
): void {
  const nodes = db.prepare(`SELECT seq, id, session_id, payload FROM session_nodes
    WHERE seq > ? AND contract = 'resource_created' AND json_extract(payload, '$.data.type') = ?
    ORDER BY seq LIMIT 128`);
  const updateNode = db.prepare("UPDATE session_nodes SET payload = ? WHERE seq = ?");
  const removeRecordRoots = db.prepare(`DELETE FROM content_roots WHERE session_id = ? AND object_id = ? AND kind = 'record' AND root_id = ?`);
  const addRecordRoot = db.prepare("INSERT OR IGNORE INTO content_roots VALUES (?, ?, 'record', ?, ?)");
  const readData = db.prepare(`SELECT contract_id AS contract, data_json FROM session_data
    WHERE session_id = ? AND object_id = ? AND ${currentDataMatches} ORDER BY contract_id`);
  const removeData = db.prepare(`DELETE FROM session_data WHERE session_id = ? AND object_id = ? AND ${currentDataMatches}`);
  const removeDataRoots = db.prepare(`DELETE FROM content_roots WHERE session_id = ? AND object_id = ? AND kind = 'data'
    AND root_id IN (SELECT value FROM json_each(?))`);
  const addData = db.prepare("INSERT INTO session_data VALUES (?, ?, ?, ?)");
  const addDataRoot = db.prepare("INSERT OR IGNORE INTO content_roots VALUES (?, ?, 'data', ?, ?)");
  let after = 0;
  for (;;) {
    const batch = nodes.all(after, resource) as CreatedRow[];
    if (!batch.length) return;
    for (const row of batch) {
      let objectId = "";
      try {
        const payload = JSON.parse(row.payload) as CreatedPayload;
        objectId = payload.data.id;
        const creationData = jsonSchema.parse(payload.data.data);
        const rows = contracts.size
          ? readData.all(row.session_id, objectId, contractScope) as { contract: string; data_json: string }[]
          : [];
        const current = rows.map(entry => ({ contract: entry.contract, data: jsonSchema.parse(JSON.parse(entry.data_json)) }));
        const next = convert({ data: creationData, current }, "object", contracts, step);
        if (!next) continue;
        if (next.dataChanged) {
          updateNode.run(JSON.stringify({ ...payload, data: { ...payload.data, data: next.data } }), row.seq);
          removeRecordRoots.run(row.session_id, objectId, row.id);
          for (const ref of referenceIds(next.data)) addRecordRoot.run(row.session_id, objectId, row.id, ref);
        }
        if (next.currentChanged && contracts.size) {
          removeData.run(row.session_id, objectId, contractScope);
          removeDataRoots.run(row.session_id, objectId, contractScope);
          for (const entry of next.current) {
            addData.run(row.session_id, objectId, entry.contract, JSON.stringify(entry.data));
            for (const ref of referenceIds(entry.data)) addDataRoot.run(row.session_id, objectId, entry.contract, ref);
          }
        }
      } catch (error) { throw migrationError(id, `object ${objectId || row.id} in session ${row.session_id}`, error); }
    }
    after = batch.at(-1)!.seq;
  }
}

function migrateTemplates(
  db: DatabaseSync,
  resource: string,
  contracts: ReadonlySet<string>,
  id: string,
  step: PluginResourceStateMigration,
): void {
  const read = db.prepare(`SELECT id, data_json FROM templates WHERE id > ? AND EXISTS (
    SELECT 1 FROM json_each(templates.data_json, '$.objects') AS object
    WHERE json_extract(object.value, '$.kind') = ?
  ) ORDER BY id LIMIT 128`);
  const write = db.prepare("UPDATE templates SET data_json = ? WHERE id = ?");
  const removeRoot = db.prepare("DELETE FROM template_content_roots WHERE template_id = ? AND content_id = ?");
  let after = "";
  for (;;) {
    const batch = read.all(after, resource) as { id: string; data_json: string }[];
    if (!batch.length) return;
    for (const row of batch) {
      try {
        const template = JSON.parse(row.data_json) as TemplateData;
        const refs = referenceIds(template);
        let changed = false;
        for (const object of template.objects) {
          if (object.kind !== resource) continue;
          const entries = object.current
            .filter(entry => contracts.has(entry.contract))
            .sort((left, right) => left.contract < right.contract ? -1 : left.contract > right.contract ? 1 : 0);
          const next = convert({ data: object.data, current: entries }, "template", contracts, step);
          if (!next) continue;
          object.data = next.data;
          object.current = [...object.current.filter(entry => !contracts.has(entry.contract)), ...next.current];
          changed = true;
        }
        if (!changed) continue;
        write.run(JSON.stringify(template), row.id);
        const retained = referenceIds(template);
        for (const ref of refs) if (!retained.has(ref)) removeRoot.run(row.id, ref);
      } catch (error) { throw migrationError(id, `template ${row.id}`, error); }
    }
    after = batch.at(-1)!.id;
  }
}

export function pluginResourceStateStorage(root: string, pluginId: string, declaration: PluginResourceStateStorageDeclaration) {
  const contracts = new Set(declaration.contracts);
  const contractScope = JSON.stringify([...contracts].sort());
  return workspacePluginMigration(root, pluginId, resourceStateStorage, declaration, step => typeof step === "function",
    (db, _scope, id, step) => {
      migrateSessionResources(db, declaration.resource, contracts, contractScope, id, step);
      migrateTemplates(db, declaration.resource, contracts, id, step);
    });
}

import type { DatabaseSync } from "node:sqlite";
import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import type { PluginRecordMigration, PluginRecordStorageDeclaration, RecordMigrationEntry } from "@asterism-app/sdk/runtime";
import { contentReferences } from "../content-references.ts";
import { recordsStorage, recordMatches } from "../record-storage.ts";
import { migrationError, workspacePluginMigration } from "./workspace-plugin.ts";

type RecordRow = { seq: number; id: string; session_id: string; contract: string; payload: string };

/** Keyset batches do not hold an open cursor over the table whose records may be rewritten. */
function* ownedRows(db: DatabaseSync, pluginId: string, scope: string) {
  const select = db.prepare(`SELECT seq, id, session_id, contract, payload FROM session_nodes WHERE seq > ? AND ${recordMatches} ORDER BY seq LIMIT 128`);
  let after = 0;
  for (;;) {
    const rows = select.all(after, scope, pluginId) as RecordRow[];
    if (!rows.length) return;
    yield* rows;
    after = rows.at(-1)!.seq;
  }
}
function readRow(row: RecordRow) {
  const payload = JSON.parse(row.payload) as { data: Json };
  return { row, payload, previous: JSON.stringify(payload.data), refs: referenceIds(payload.data) };
}
function migrateRecords(db: DatabaseSync, pluginId: string, scope: string, id: string, step: PluginRecordMigration): void {
  const update = db.prepare("UPDATE session_nodes SET payload = ? WHERE seq = ?");
  function write({ row, payload, previous, refs }: ReturnType<typeof readRow>, converted: Json): void {
    try {
      const data = jsonSchema.parse(converted);
      if (refs !== referenceIds(data)) throw new Error("Record migrations must preserve content references.");
      if (JSON.stringify(data) !== previous) update.run(JSON.stringify({ ...payload, data }), row.seq);
    } catch (error) { throw migrationError(id, `record ${row.id}`, error); }
  }
  if (typeof step === "function") {
    for (const row of ownedRows(db, pluginId, scope)) {
      const record = readRow(row);
      let data: Json;
      try { data = step(row.contract, record.payload.data); }
      catch (error) { throw migrationError(id, `record ${row.id}`, error); }
      write(record, data);
    }
    return;
  }

  // Index only membership, not payloads. Read one complete group at a time, even when its records interleave with others.
  db.exec(`CREATE TEMP TABLE record_migration_groups (
    session_id TEXT NOT NULL, group_key TEXT NOT NULL, seq INTEGER NOT NULL,
    PRIMARY KEY (session_id, group_key, seq)
  ) WITHOUT ROWID`);
  const add = db.prepare("INSERT INTO record_migration_groups VALUES (?, ?, ?)");
  for (const row of ownedRows(db, pluginId, scope)) {
    try {
      const key = step.groupBy({ contract: row.contract, data: (JSON.parse(row.payload) as { data: Json }).data });
      if (key !== null) {
        if (typeof key !== "string") throw new Error("A migration group key must be a string or null.");
        add.run(row.session_id, key, row.seq);
      }
    } catch (error) { throw migrationError(id, `record ${row.id}`, error); }
  }
  const groupRows = db.prepare(`SELECT n.seq, n.id, n.session_id, n.contract, n.payload
    FROM record_migration_groups g JOIN session_nodes n ON n.seq = g.seq
    WHERE g.session_id = ? AND g.group_key = ? ORDER BY g.seq`);
  // This cursor reads only the temporary index, never the table being updated.
  const groups = db.prepare("SELECT DISTINCT session_id, group_key FROM record_migration_groups ORDER BY session_id, group_key");
  for (const { session_id, group_key } of groups.iterate() as Iterable<{ session_id: string; group_key: string }>) {
    const records = (groupRows.all(session_id, group_key) as RecordRow[]).map(readRow);
    const input: RecordMigrationEntry[] = records.map(({ row, payload }) => ({ contract: row.contract, data: payload.data }));
    let output: readonly Json[];
    try {
      output = step.migrate(input);
      if (!Array.isArray(output) || output.length !== records.length)
        throw new Error("A group migration must return one payload per record, in order.");
    } catch (error) { throw migrationError(id, `group ${JSON.stringify(group_key)} in session ${session_id}`, error); }
    for (const [index, record] of records.entries()) write(record, output[index]!);
  }
  db.exec("DROP TABLE record_migration_groups");
}

/** A logical storage unit in the workspace file, with its own version instead of SQLite's user_version. */
export function pluginRecordStorage(root: string, pluginId: string, declaration: PluginRecordStorageDeclaration) {
  return workspacePluginMigration(root, pluginId, recordsStorage, declaration,
    step => typeof step === "function" || !!step && typeof step.groupBy === "function" && typeof step.migrate === "function",
    (db, scope, id, step) => migrateRecords(db, pluginId, scope, id, step));
}

function referenceIds(data: Json): string {
  return JSON.stringify(contentReferences(data).map(ref => ref["$asterism.content"]).sort());
}

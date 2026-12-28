import type { DatabaseSync } from "node:sqlite";
import { belongsTo, jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import type { PluginRecordMigration, PluginRecordStorageDeclaration, RecordMigrationEntry } from "@asterism-app/sdk/runtime";
import { contentReferences } from "../content-references.ts";
import { recordsStorage, recordMatches } from "../record-storage.ts";
import { migrationError, workspacePluginMigration, type ContractHistory } from "./workspace-plugin.ts";

type RecordRow = { seq: number; id: string; session_id: string; contract: string; payload: string };
type RecordGroup = PluginRecordStorageDeclaration & { contractHistory: ContractHistory | null };

/** Trace each current name backwards. No historical name can be reused, including by another group. */
export function recordMigrationGroups(pluginId: string, groups: readonly PluginRecordStorageDeclaration[]): RecordGroup[] {
  const claimed = new Set(groups.flatMap(group => group.contracts));
  return groups.map(group => {
    const names = [...group.contracts];
    const changes: { version: number; contracts: string[] }[] = [];
    let contracts = group.contracts;
    for (const [key, step] of Object.entries(group.migrations).sort(([a], [b]) => Number(b) - Number(a))) {
      if (!step || typeof step !== "object" || !("rename" in step)) continue;
      const version = Number(key), { from, to } = step.rename;
      if (!Number.isSafeInteger(version) || version < 1 || version >= group.version || String(version) !== key
        || !contracts.includes(to) || typeof from !== "string" || !belongsTo(pluginId, from) || claimed.has(from))
        throw new Error(`Invalid record contract rename for ${pluginId}/${group.id} at version ${key}.`);
      claimed.add(from);
      names.push(from);
      const previous = contracts.map(name => name === to ? from : name);
      changes.push({ version, contracts: previous });
      contracts = previous;
    }
    const contractHistory = changes.length ? {
      names, at: (version: number) => changes.findLast(change => version <= change.version)?.contracts ?? group.contracts,
    } : null;
    return { ...group, contractHistory };
  });
}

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
  if (typeof step === "object" && "rename" in step) {
    const { from, to } = step.rename;
    db.prepare(`UPDATE session_nodes SET payload = json_set(payload, '$.contract', ?) WHERE ${recordMatches}`)
      .run(to, JSON.stringify([from]), pluginId);
    return;
  }
  const update = db.prepare("UPDATE session_nodes SET payload = ? WHERE seq = ?");
  function write({ row, payload, previous, refs }: ReturnType<typeof readRow>, converted: Json): void {
    try {
      const data = jsonSchema.parse(converted);
      if (refs !== referenceIds(data)) throw new Error("Record migrations must preserve content references.");
      if (JSON.stringify(data) !== previous) update.run(JSON.stringify({ ...payload, data }), row.seq);
    } catch (error) { throw migrationError(id, `record ${row.id}`, error); }
  }
  if (typeof step === "function") {
    const at = db.prepare("SELECT contract, payload FROM session_nodes WHERE session_id = ? ORDER BY seq LIMIT 1 OFFSET ?");
    const parent = db.prepare("SELECT parent_id FROM session_nodes WHERE session_id = ? AND id = ?");
    for (const row of ownedRows(db, pluginId, scope)) {
      const record = readRow(row);
      let data: Json;
      try {
        data = step(row.contract, record.payload.data, {
          recordAt(sequence) {
            if (!Number.isSafeInteger(sequence) || sequence < 1) return null;
            const match = at.get(row.session_id, sequence - 1);
            if (!match) return null;
            const { source, data } = JSON.parse(match.payload as string);
            return source?.plugin === pluginId ? { contract: match.contract as string, data } : null;
          },
          parentId(recordId) {
            const match = parent.get(row.session_id, recordId);
            if (!match) throw new Error(`Record ${recordId} is not in this session.`);
            return match.parent_id as string | null;
          },
        });
      } catch (error) { throw migrationError(id, `record ${row.id}`, error); }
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
export function pluginRecordStorage(root: string, pluginId: string, declaration: RecordGroup) {
  return workspacePluginMigration(root, pluginId, recordsStorage, declaration,
    step => typeof step === "function" || !!step && typeof step === "object"
      && ("rename" in step || typeof step.groupBy === "function" && typeof step.migrate === "function"),
    (db, scope, id, step) => migrateRecords(db, pluginId, scope, id, step));
}

function referenceIds(data: Json): string {
  return JSON.stringify(contentReferences(data).map(ref => ref["$asterism.content"]).sort());
}

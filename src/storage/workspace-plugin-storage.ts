import type { DatabaseSync } from "node:sqlite";
import { belongsTo } from "@asterism-app/sdk/contracts";
import type { CurrentPluginStorage, CurrentWorkspaceStorage } from "../plugins/storage-declaration.ts";

type Kind = CurrentWorkspaceStorage["kind"];
const versionTables = { records: "plugin_record_versions", "current-data": "plugin_current_data_versions" } satisfies Record<Kind, string>;
export function pluginVersionSchemaSql(kind: Kind): string {
  return `CREATE TABLE ${versionTables[kind]} (
    plugin_id TEXT NOT NULL,
    storage_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    PRIMARY KEY (plugin_id, storage_id)
  ) STRICT;`;
}

export interface WorkspacePluginStorage<K extends Kind = Kind> {
  kind: K;
  hasRows(db: DatabaseSync, pluginId: string, contracts: string): boolean;
}

/** Within a storage kind, each owned contract belongs to at most one migration group. */
export function workspacePluginDeclarations<T extends CurrentPluginStorage, K extends Kind>(
  pluginId: string, declarations: readonly T[], kind: K,
): Extract<T, { kind: K }>[] {
  const ids = new Set<string>(), contracts = new Set<string>();
  return declarations.filter((declaration): declaration is Extract<T, { kind: K }> => {
    if (!("id" in declaration) || declaration.kind !== kind) return false;
    const { id, version } = declaration;
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || ids.has(id) || !Number.isSafeInteger(version) || version < 1 || !declaration.contracts.length)
      throw new Error(`Invalid ${kind} storage declaration for ${pluginId}: ${id}.`);
    ids.add(id);
    for (const contract of declaration.contracts) {
      if (!belongsTo(pluginId, contract) || contracts.has(contract))
        throw new Error(`Storage ${kind}:${pluginId}/${id} requires a unique owned contract: ${contract}.`);
      contracts.add(contract);
    }
    return true;
  });
}

export function registeredGroups(db: DatabaseSync, kind: Kind, pluginId: string): string[] {
  return (db.prepare(`SELECT storage_id FROM ${versionTables[kind]} WHERE plugin_id = ?`).all(pluginId) as { storage_id: string }[])
    .map(row => row.storage_id);
}
export function groupVersion(db: DatabaseSync, kind: Kind, pluginId: string, storageId: string): number | undefined {
  return (db.prepare(`SELECT version FROM ${versionTables[kind]} WHERE plugin_id = ? AND storage_id = ?`)
    .get(pluginId, storageId) as { version: number } | undefined)?.version;
}
export function writeGroupVersion(db: DatabaseSync, kind: Kind, pluginId: string, storageId: string, version: number): void {
  db.prepare(`INSERT INTO ${versionTables[kind]} VALUES (?, ?, ?)
    ON CONFLICT(plugin_id, storage_id) DO UPDATE SET version = excluded.version`).run(pluginId, storageId, version);
}
export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = run();
    db.exec("COMMIT;");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK;");
    throw error;
  }
}

/** Register empty groups before the first write. Business startup never converts existing payloads. */
export function initializeWorkspacePluginStorage(db: DatabaseSync, adapters: readonly WorkspacePluginStorage[], prepared: {
  declarations: ReadonlyMap<string, readonly CurrentPluginStorage[]>;
  failures: ReadonlyMap<string, string>;
}): void {
  const missing: { pluginId: string; declaration: CurrentWorkspaceStorage; adapter: WorkspacePluginStorage }[] = [];
  for (const [pluginId, declarations] of prepared.declarations) {
    if (prepared.failures.has(pluginId)) continue;
    for (const adapter of adapters) for (const declaration of workspacePluginDeclarations(pluginId, declarations, adapter.kind)) {
      const found = groupVersion(db, adapter.kind, pluginId, declaration.id);
      if (found === undefined) missing.push({ pluginId, declaration, adapter });
      else if (found !== declaration.version)
        throw new Error(`Storage ${adapter.kind}:${pluginId}/${declaration.id} was not prepared.`);
    }
  }
  if (!missing.length) return;
  const register = () => {
    for (const { pluginId, declaration, adapter } of missing) {
      if (declaration.version !== 1 && adapter.hasRows(db, pluginId, JSON.stringify(declaration.contracts)))
        throw new Error(`Storage ${adapter.kind}:${pluginId}/${declaration.id} was not prepared.`);
      writeGroupVersion(db, adapter.kind, pluginId, declaration.id, declaration.version);
    }
  };
  if (db.isTransaction) register();
  else transaction(db, register);
}

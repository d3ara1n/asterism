import type { DatabaseSync } from "node:sqlite";
import { belongsTo } from "@asterism-app/sdk/contracts";
import type { CurrentPluginStorage, CurrentWorkspaceStorage } from "../plugins/storage-declaration.ts";

type Kind = CurrentWorkspaceStorage["kind"];
const versionTables = {
  records: "plugin_record_versions",
  "current-data": "plugin_current_data_versions",
  "resource-state": "plugin_resource_state_versions",
} satisfies Record<Kind, string>;
export function pluginVersionSchemaSql(kind: Kind): string {
  return `CREATE TABLE ${versionTables[kind]} (
    plugin_id TEXT NOT NULL,
    storage_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    contracts_json TEXT,
    PRIMARY KEY (plugin_id, storage_id)
  ) STRICT;`;
}

export interface WorkspacePluginStorage<K extends Kind = Kind> {
  kind: K;
  hasRows(db: DatabaseSync, pluginId: string, contracts: string): boolean;
}

export interface RegisteredWorkspaceGroup {
  id: string;
  version: number;
  /** Canonical sorted contract set, or null for pre-v40 rows awaiting one-time baseline. */
  contracts: readonly string[] | null;
}

export function canonicalContracts(contracts: readonly string[]): string[] {
  return [...contracts].sort();
}

export function serializeContracts(contracts: readonly string[]): string {
  return JSON.stringify(canonicalContracts(contracts));
}

export function sameContracts(left: readonly string[], right: readonly string[]): boolean {
  return serializeContracts(left) === serializeContracts(right);
}

function parseStoredContracts(raw: string | null): string[] | null {
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some(item => typeof item !== "string"))
    throw new Error("Invalid persisted storage contract membership.");
  return canonicalContracts(parsed);
}

export function storageMembership(declaration: CurrentWorkspaceStorage): string[] {
  if (declaration.kind !== "resource-state") return [...declaration.contracts];
  return [`resource:${declaration.resource}`, ...declaration.contracts.map(contract => `data:${contract}`)];
}

/** Within a storage kind, each owned contract belongs to at most one migration group. */
export function workspacePluginDeclarations<T extends CurrentPluginStorage, K extends Kind>(
  pluginId: string, declarations: readonly T[], kind: K,
): Extract<T, { kind: K }>[] {
  const ids = new Set<string>(), members = new Set<string>();
  return declarations.filter((declaration): declaration is Extract<T, { kind: K }> => {
    if (!("id" in declaration) || declaration.kind !== kind) return false;
    const { id, version } = declaration;
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || ids.has(id) || !Number.isSafeInteger(version) || version < 1)
      throw new Error(`Invalid ${kind} storage declaration for ${pluginId}: ${id}.`);
    if (declaration.kind === "resource-state") {
      if (!belongsTo(pluginId, declaration.resource))
        throw new Error(`Storage ${kind}:${pluginId}/${id} requires an owned resource kind: ${declaration.resource}.`);
    } else if (!declaration.contracts.length) {
      throw new Error(`Invalid ${kind} storage declaration for ${pluginId}: ${id}.`);
    }
    ids.add(id);
    for (const contract of declaration.contracts) {
      if (!belongsTo(pluginId, contract))
        throw new Error(`Storage ${kind}:${pluginId}/${id} requires a unique owned contract: ${contract}.`);
    }
    for (const member of storageMembership(declaration)) {
      if (members.has(member))
        throw new Error(`Storage ${kind}:${pluginId}/${id} requires a unique owned contract: ${member}.`);
      members.add(member);
    }
    return true;
  });
}

/** Current-data contracts cannot belong to both a current-data group and a resource-state group in the same plugin. */
export function assertDisjointDataContracts(pluginId: string, currentData: readonly { id: string; contracts: readonly string[] }[],
  resourceStates: readonly { id: string; contracts: readonly string[] }[]): void {
  const claimed = new Map<string, string>();
  for (const group of currentData) for (const contract of group.contracts) claimed.set(contract, `current-data:${pluginId}/${group.id}`);
  for (const group of resourceStates) {
    for (const contract of group.contracts) {
      const other = claimed.get(contract);
      if (other)
        throw new Error(`Storage resource-state:${pluginId}/${group.id} cannot claim contract ${contract}, which is already declared by ${other}.`);
    }
  }
}

export function registeredGroups(db: DatabaseSync, kind: Kind, pluginId: string): RegisteredWorkspaceGroup[] {
  return (db.prepare(`SELECT storage_id, version, contracts_json FROM ${versionTables[kind]} WHERE plugin_id = ?`)
    .all(pluginId) as { storage_id: string; version: number; contracts_json: string | null }[])
    .map(row => ({ id: row.storage_id, version: row.version, contracts: parseStoredContracts(row.contracts_json) }));
}
export function registeredContractOwners(groups: readonly RegisteredWorkspaceGroup[]): Map<string, string> {
  const owners = new Map<string, string>();
  for (const group of groups) {
    if (!group.contracts) continue;
    for (const contract of group.contracts) owners.set(contract, group.id);
  }
  return owners;
}
export function groupState(db: DatabaseSync, kind: Kind, pluginId: string, storageId: string): RegisteredWorkspaceGroup | undefined {
  const row = db.prepare(`SELECT storage_id, version, contracts_json FROM ${versionTables[kind]} WHERE plugin_id = ? AND storage_id = ?`)
    .get(pluginId, storageId) as { storage_id: string; version: number; contracts_json: string | null } | undefined;
  return row ? { id: row.storage_id, version: row.version, contracts: parseStoredContracts(row.contracts_json) } : undefined;
}
export function writeGroupState(db: DatabaseSync, kind: Kind, pluginId: string, storageId: string, version: number, contracts: readonly string[]): void {
  db.prepare(`INSERT INTO ${versionTables[kind]} (plugin_id, storage_id, version, contracts_json) VALUES (?, ?, ?, ?)
    ON CONFLICT(plugin_id, storage_id) DO UPDATE SET version = excluded.version, contracts_json = excluded.contracts_json`)
    .run(pluginId, storageId, version, serializeContracts(contracts));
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

/** Register empty groups and baseline legacy rows before the first write. Business startup never converts existing payloads. */
export function initializeWorkspacePluginStorage(db: DatabaseSync, adapters: readonly WorkspacePluginStorage[], prepared: {
  declarations: ReadonlyMap<string, readonly CurrentPluginStorage[]>;
  failures: ReadonlyMap<string, string>;
}): void {
  const writes: { pluginId: string; declaration: CurrentWorkspaceStorage; adapter: WorkspacePluginStorage; checkEmpty: boolean }[] = [];
  for (const [pluginId, declarations] of prepared.declarations) {
    if (prepared.failures.has(pluginId)) continue;
    assertDisjointDataContracts(pluginId,
      workspacePluginDeclarations(pluginId, declarations, "current-data"),
      workspacePluginDeclarations(pluginId, declarations, "resource-state"));
    for (const adapter of adapters) {
      const matching = workspacePluginDeclarations(pluginId, declarations, adapter.kind);
      const declaredIds = new Set(matching.map(item => item.id));
      const registered = registeredGroups(db, adapter.kind, pluginId);
      const registeredById = new Map(registered.map(group => [group.id, group]));
      const owners = registeredContractOwners(registered);
      for (const group of registered) {
        if (!declaredIds.has(group.id))
          throw new Error(`Storage ${adapter.kind}:${pluginId}/${group.id} was not prepared.`);
      }
      for (const declaration of matching) {
        const membership = storageMembership(declaration);
        for (const contract of membership) {
          const owner = owners.get(contract);
          if (owner !== undefined && owner !== declaration.id)
            throw new Error(`Storage ${adapter.kind}:${pluginId}/${declaration.id} was not prepared.`);
        }
        const found = registeredById.get(declaration.id);
        if (found === undefined) writes.push({ pluginId, declaration, adapter, checkEmpty: true });
        else if (found.version !== declaration.version)
          throw new Error(`Storage ${adapter.kind}:${pluginId}/${declaration.id} was not prepared.`);
        else if (found.contracts === null) writes.push({ pluginId, declaration, adapter, checkEmpty: false });
        else if (!sameContracts(found.contracts, membership))
          throw new Error(`Storage ${adapter.kind}:${pluginId}/${declaration.id} was not prepared.`);
      }
    }
  }
  if (!writes.length) return;
  const register = () => {
    for (const { pluginId, declaration, adapter, checkEmpty } of writes) {
      const membership = storageMembership(declaration);
      if (checkEmpty && declaration.version !== 1 && adapter.hasRows(db, pluginId, serializeContracts(membership)))
        throw new Error(`Storage ${adapter.kind}:${pluginId}/${declaration.id} was not prepared.`);
      writeGroupState(db, adapter.kind, pluginId, declaration.id, declaration.version, membership);
    }
  };
  if (db.isTransaction) register();
  else transaction(db, register);
}

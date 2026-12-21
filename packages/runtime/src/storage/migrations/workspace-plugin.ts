import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { CurrentWorkspaceStorage } from "../../plugins/storage-declaration.ts";
import { workspaceDatabasePath } from "../formats.ts";
import {
  groupState, registeredContractOwners, registeredGroups, serializeContracts, storageMembership, transaction, writeGroupState,
  type WorkspacePluginStorage,
} from "../workspace-plugin-storage.ts";
import { migrationPath, type StorageDefinition } from "./engine.ts";

function inspectWorkspace<T>(file: string, read: (db: DatabaseSync) => T): T | undefined {
  if (!existsSync(file)) return undefined;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (Number(db.prepare("PRAGMA user_version").get()!.user_version) === 0
      && !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' LIMIT 1").get()) return undefined;
    return read(db);
  } finally { db.close(); }
}

/** Preparation alone needs historical names. Runtime declarations contain only the current membership. */
export interface ContractHistory {
  names: readonly string[];
  at(version: number): readonly string[];
}
type MigrationGroup = CurrentWorkspaceStorage & { contractHistory?: ContractHistory | null };

/** Validate that registered groups remain declared and their contract membership has not changed unexpectedly. */
export function requireRegisteredWorkspaceGroups(root: string, pluginId: string, adapter: WorkspacePluginStorage,
  declarations: readonly MigrationGroup[]): void {
  const { kind } = adapter, label = kind === "records" ? "record" : kind;
  inspectWorkspace(workspaceDatabasePath(root), db => {
    const registered = registeredGroups(db, kind, pluginId);
    const registeredById = new Map(registered.map(group => [group.id, group]));
    const declaredIds = new Set(declarations.map(item => item.id));
    const missing = registered.find(group => !declaredIds.has(group.id));
    if (missing) throw new Error(`Plugin ${pluginId} does not declare ${label} storage ${missing.id}. Install a compatible version.`);
    const owners = registeredContractOwners(registered);
    for (const declaration of declarations) {
      const id = `${kind}:${pluginId}/${declaration.id}`;
      const existing = registeredById.get(declaration.id);
      const history = declaration.contractHistory;
      const membership = history?.at(existing?.version ?? 1) ?? storageMembership(declaration);
      for (const contract of history?.names ?? membership) {
        const owner = owners.get(contract);
        if (owner !== undefined && owner !== declaration.id)
          throw new Error(`Storage ${id} cannot claim contract ${contract}, which is already registered to ${owner}.`);
      }
      if (history && (!existing || existing.version < declaration.version)) {
        const outside = history.names.filter(name => !membership.includes(name));
        if (adapter.hasRows(db, pluginId, serializeContracts(outside)))
          throw new Error(`Storage ${id} cannot rename contracts with conflicting existing data: ${outside.join(", ")}.`);
      }
      if (!existing || existing.contracts === null) continue;
      const storedSet = new Set(existing.contracts), declaredSet = new Set(membership);
      const removed = existing.contracts.filter(contract => !declaredSet.has(contract));
      if (removed.length)
        throw new Error(`Storage ${id} removed registered contracts: ${removed.join(", ")}.`);
      const added = membership.filter(contract => !storedSet.has(contract));
      if (!added.length) continue;
      if (existing.version === declaration.version)
        throw new Error(`Storage ${id} changed contracts at version ${existing.version}: added ${added.join(", ")}.`);
      if (existing.version < declaration.version && adapter.hasRows(db, pluginId, serializeContracts(added)))
        throw new Error(`Storage ${id} cannot add contracts with existing data at version ${existing.version}: ${added.join(", ")}.`);
    }
  });
}

export function workspacePluginMigration<T>(root: string, pluginId: string, adapter: WorkspacePluginStorage,
  declaration: MigrationGroup & { migrations: Readonly<Record<number, T>> },
  valid: (step: T) => boolean,
  migrate: (db: DatabaseSync, scope: string, id: string, step: T) => void): StorageDefinition {
  const file = workspaceDatabasePath(root);
  const { id: storageId, version } = declaration, { kind } = adapter;
  const membership = storageMembership(declaration);
  const id = `${kind}:${pluginId}/${storageId}`;
  const scope = (at: number) => serializeContracts(declaration.contractHistory?.at(at) ?? membership);
  return { id, file, inspect() {
    const from = inspectWorkspace(file, db => groupState(db, kind, pluginId, storageId)?.version ?? (adapter.hasRows(db, pluginId, scope(1)) ? 1 : undefined));
    if (from === undefined || from === version) return null;
    const steps = migrationPath(id, from, version, declaration.migrations);
    if (!steps.every(valid)) throw new Error(`Invalid migration step for ${id}.`);
    return { change: { id, from, to: version }, apply() {
      const db = new DatabaseSync(file);
      try {
        db.exec("PRAGMA foreign_keys = ON;");
        transaction(db, () => {
          for (const [index, step] of steps.entries()) migrate(db, scope(from + index), id, step);
          writeGroupState(db, kind, pluginId, storageId, version, membership);
        });
      } finally { db.close(); }
    } };
  } };
}

export function migrationError(id: string, target: string, error: unknown): Error {
  return new Error(`Could not migrate ${target} in ${id}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
}

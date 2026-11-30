import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { CurrentWorkspaceStorage } from "../../plugins/storage-declaration.ts";
import { workspaceDatabasePath } from "../formats.ts";
import { groupVersion, registeredGroups, transaction, writeGroupVersion, type WorkspacePluginStorage } from "../workspace-plugin-storage.ts";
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

/** Older packages must declare their registered groups even if they have no migration to run. */
export function requireRegisteredWorkspaceGroups(root: string, pluginId: string, kind: CurrentWorkspaceStorage["kind"],
  declarations: readonly CurrentWorkspaceStorage[]): void {
  inspectWorkspace(workspaceDatabasePath(root), db => {
    const declared = new Set(declarations.map(item => item.id));
    const missing = registeredGroups(db, kind, pluginId).find(id => !declared.has(id));
    if (missing) throw new Error(`Plugin ${pluginId} does not declare ${kind === "records" ? "record" : kind} storage ${missing}. Install a compatible version.`);
  });
}

export function workspacePluginMigration<T>(root: string, pluginId: string, adapter: WorkspacePluginStorage,
  declaration: CurrentWorkspaceStorage & { migrations: Readonly<Record<number, T>> },
  valid: (step: T) => boolean,
  migrate: (db: DatabaseSync, scope: string, id: string, step: T) => void): StorageDefinition {
  const file = workspaceDatabasePath(root);
  const { id: storageId, version } = declaration, { kind } = adapter;
  const id = `${kind}:${pluginId}/${storageId}`, scope = JSON.stringify(declaration.contracts);
  return { id, file, inspect() {
    const from = inspectWorkspace(file, db => groupVersion(db, kind, pluginId, storageId) ?? (adapter.hasRows(db, pluginId, scope) ? 1 : undefined));
    if (from === undefined || from === version) return null;
    const steps = migrationPath(id, from, version, declaration.migrations);
    if (!steps.every(valid)) throw new Error(`Invalid migration step for ${id}.`);
    return { change: { id, from, to: version }, apply() {
      const db = new DatabaseSync(file);
      try {
        db.exec("PRAGMA foreign_keys = ON;");
        transaction(db, () => {
          for (const step of steps) migrate(db, scope, id, step);
          writeGroupVersion(db, kind, pluginId, storageId, version);
        });
      } finally { db.close(); }
    } };
  } };
}

export function migrationError(id: string, target: string, error: unknown): Error {
  return new Error(`Could not migrate ${target} in ${id}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
}

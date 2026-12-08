import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sessionSchemaSql } from "../session/schema.ts";
import { applicationStorage } from "../shared/application.ts";
import { contentSchemaSql } from "./content-store.ts";
import { templateSchemaSql } from "./templates.ts";
import { initializeWorkspacePluginStorage, pluginVersionSchemaSql } from "../storage/workspace-plugin-storage.ts";
import { recordsStorage } from "../storage/record-storage.ts";
import { currentDataStorage } from "../storage/current-data-storage.ts";
import { resourceStateStorage } from "../storage/resource-state-storage.ts";
import type { PreparedPluginStorage } from "../plugins/loader.ts";
import { workspaceDatabaseVersion, workspaceDatabasePath } from "../storage/formats.ts";
import { mcpSchemaSql } from "../mcp/storage.ts";
import { tutorialTemplate } from "./tutorial-template.ts";

/** Business database opening consumes prepared formats only; pre-window data preparation handles upgrades. */
export class DatabaseVersionError extends Error {
  constructor(readonly directory: string, found: number) {
    super(`Workspace database format ${found} does not match this build (${workspaceDatabaseVersion}). Prepare the data before opening the workspace.`);
  }
}

const workspacePluginStores = [recordsStorage, currentDataStorage, resourceStateStorage];

export function openDatabase(root: string, prepared?: PreparedPluginStorage): DatabaseSync {
  mkdirSync(join(root, applicationStorage.databaseDirectory), { recursive: true });
  const db = new DatabaseSync(workspaceDatabasePath(root));
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    // New databases are created and stamped only here; pre-window preparation upgrades existing databases.
    const version = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    if (version === 0 && !db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").get()) {
      db.exec("BEGIN IMMEDIATE;");
      initializeWorkspace(db);
      // Register empty stores before writing host-supplied templates in the current format.
      if (prepared) initializeWorkspacePluginStorage(db, workspacePluginStores, prepared);
      seedWorkspace(db);
      db.exec(`PRAGMA user_version = ${workspaceDatabaseVersion}; COMMIT;`);
    }
    else if (version !== workspaceDatabaseVersion) throw new DatabaseVersionError(join(root, applicationStorage.databaseDirectory), version);
    else if (prepared) initializeWorkspacePluginStorage(db, workspacePluginStores, prepared);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function initializeWorkspace(db: DatabaseSync): void {
  db.exec(`
      CREATE TABLE workspace (id TEXT PRIMARY KEY, title TEXT NOT NULL);
      ${sessionSchemaSql}
      ${mcpSchemaSql}
      CREATE TABLE object_views (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, object_id TEXT NOT NULL,
        x REAL NOT NULL, y REAL NOT NULL, hidden INTEGER NOT NULL DEFAULT 0,
        collapsed INTEGER NOT NULL DEFAULT 0,
        width REAL, height REAL,
        CHECK ((width IS NULL AND height IS NULL) OR (width > 0 AND height > 0 AND width IS NOT NULL AND height IS NOT NULL)),
        PRIMARY KEY(session_id, object_id)
      );
      CREATE TABLE viewports (session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, x REAL NOT NULL, y REAL NOT NULL, zoom REAL NOT NULL);
      ${islandsTableSql}
      -- Session-level submission deduplication for home sends; agent-internal submission deduplication belongs to agent resource state.
      CREATE TABLE session_submissions (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE
      ) STRICT;
      -- Current session data; an empty object_id denotes session scope, with typed contracts independent of the timeline.
      CREATE TABLE session_data (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        object_id TEXT NOT NULL, contract_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        PRIMARY KEY(session_id, object_id, contract_id)
      ) STRICT;
      ${templateSchemaSql}
      ${contentSchemaSql}
      ${pluginVersionSchemaSql("records")}
      ${pluginVersionSchemaSql("current-data")}
      ${pluginVersionSchemaSql("resource-state")}`);
}

function seedWorkspace(db: DatabaseSync): void {
  db.prepare("INSERT INTO workspace VALUES (?, ?)").run(randomUUID(), "Personal workspace");
  // Seed an ordinary user template only when the workspace is created, never on reopen or upgrade.
  db.prepare("INSERT INTO templates (id, title, created_at, data_json, folder_id) VALUES (?, ?, ?, ?, NULL)")
    .run(randomUUID(), tutorialTemplate.title, new Date().toISOString(), JSON.stringify(tutorialTemplate.data));
}

/** Restorable ordinary island arrangement per session, validated as a whole when written and read. */
const islandsTableSql = `
      CREATE TABLE workbench_islands (
        session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
        islands_json TEXT NOT NULL,
        focused_island_id TEXT,
        canvas_visible INTEGER NOT NULL DEFAULT 1 CHECK (canvas_visible IN (0, 1))
      ) STRICT;`;

/** Startup cleanup hard-deletes archived sessions past retention, cascades associated rows through foreign keys, and leaves orphan content for the subsequently constructed store. */
export function collectExpiredSessions(db: DatabaseSync, now: number, retentionDays: number | null): number {
  if (retentionDays === null) return 0;
  const cutoff = new Date(now - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  return Number(db.prepare("DELETE FROM sessions WHERE archived_at IS NOT NULL AND archived_at <= ?").run(cutoff).changes);
}

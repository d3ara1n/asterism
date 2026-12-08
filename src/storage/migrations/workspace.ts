import { workspaceDatabasePath, workspaceDatabaseVersion } from "../formats.ts";
import { pluginVersionSchemaSql } from "../workspace-plugin-storage.ts";
import { sqliteStorage } from "./engine.ts";

export function workspaceStorage(root: string) {
  return sqliteStorage({ id: "workspace", file: workspaceDatabasePath(root), version: workspaceDatabaseVersion, migrations: {
    29: db => { db.exec(`CREATE INDEX session_nodes_pending ON session_nodes(session_id) WHERE json_extract(payload, '$.pending') = 1;`); },
    // Existing sessions and templates start without a folder; no membership is invented for them.
    30: db => { db.exec(`CREATE TABLE folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, created_at TEXT NOT NULL) STRICT;
      ALTER TABLE sessions ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
      ALTER TABLE templates ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;`); },
    31: db => { db.exec("ALTER TABLE sessions ADD COLUMN completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1));"); },
    // The single focus island became an island arrangement; a focused object is not carried over as an island.
    32: db => { db.exec(`DROP TABLE workbench_focus;
      CREATE TABLE workbench_islands (
        session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
        islands_json TEXT NOT NULL
      ) STRICT;`); },
    // Existing sessions get a fresh inactivity baseline instead of inheriting their historical creation time.
    33: db => {
      db.exec(`ALTER TABLE sessions ADD COLUMN sleeping_at TEXT;
        ALTER TABLE sessions ADD COLUMN last_opened_at TEXT NOT NULL DEFAULT '';
        ALTER TABLE sessions ADD COLUMN keep_awake INTEGER NOT NULL DEFAULT 0 CHECK (keep_awake IN (0, 1));`);
      db.prepare("UPDATE sessions SET last_opened_at = ?").run(new Date().toISOString());
    },
    // Earlier starts were not recorded; existing templates begin without a use time.
    34: db => { db.exec("ALTER TABLE templates ADD COLUMN last_used_at TEXT;"); },
    35: db => { db.exec(`CREATE TABLE plugin_record_versions (
      plugin_id TEXT NOT NULL,
      storage_id TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version > 0),
      PRIMARY KEY (plugin_id, storage_id)
    ) STRICT;`); },
    36: db => { db.exec(`CREATE TABLE plugin_current_data_versions (
      plugin_id TEXT NOT NULL,
      storage_id TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version > 0),
      PRIMARY KEY (plugin_id, storage_id)
    ) STRICT;`); },
    37: db => { db.exec("ALTER TABLE workbench_islands ADD COLUMN focused_island_id TEXT;"); },
    // Existing templates did not record focus and continue to start at the canvas.
    38: db => { db.exec("UPDATE templates SET data_json = json_set(data_json, '$.focusedObjectId', NULL);"); },
    // Existing version rows predate persisted contract membership; startup baselines them once before enforcing strict membership.
    39: db => {
      db.exec(`ALTER TABLE plugin_record_versions ADD COLUMN contracts_json TEXT;
        ALTER TABLE plugin_current_data_versions ADD COLUMN contracts_json TEXT;`);
    },
    40: db => {
      db.exec(pluginVersionSchemaSql("resource-state"));
    },
    // Existing sessions and templates keep the canvas visible until the user hides it.
    41: db => {
      db.exec(`ALTER TABLE workbench_islands ADD COLUMN canvas_visible INTEGER NOT NULL DEFAULT 1 CHECK (canvas_visible IN (0, 1));
        UPDATE templates SET data_json = json_set(data_json, '$.canvasVisible', json('true'));`);
    },
  } });
}

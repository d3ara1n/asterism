import type { WorkspacePluginStorage } from "./workspace-plugin-storage.ts";

/** Both the qualified contract and the stamped provenance establish record ownership. */
export const recordMatches = `contract IN (SELECT value FROM json_each(?)) AND json_extract(payload, '$.source.plugin') = ?`;
export const recordsStorage: WorkspacePluginStorage<"records"> = {
  kind: "records",
  hasRows: (db, pluginId, scope) => !!db.prepare(`SELECT 1 FROM session_nodes WHERE ${recordMatches} LIMIT 1`).get(scope, pluginId),
};

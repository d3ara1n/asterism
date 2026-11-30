import type { WorkspacePluginStorage } from "./workspace-plugin-storage.ts";

export const currentDataMatches = `contract_id IN (SELECT value FROM json_each(?))`;
export const templateCurrentDataMatches = `EXISTS (
  SELECT 1 FROM json_each(templates.data_json, '$.objects') AS object
  JOIN json_each(object.value, '$.current') AS entry
  WHERE json_extract(entry.value, '$.contract') IN (SELECT value FROM json_each(?))
)`;
export const currentDataStorage: WorkspacePluginStorage<"current-data"> = {
  kind: "current-data",
  hasRows: (db, _pluginId, scope) =>
    !!db.prepare(`SELECT 1 FROM session_data WHERE ${currentDataMatches} LIMIT 1`).get(scope)
    || !!db.prepare(`SELECT 1 FROM templates WHERE ${templateCurrentDataMatches} LIMIT 1`).get(scope),
};

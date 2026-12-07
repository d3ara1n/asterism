import type { WorkspacePluginStorage } from "./workspace-plugin-storage.ts";
import { currentDataMatches, templateCurrentDataMatches } from "./current-data-storage.ts";

const resourceCreatedMatches = `contract = 'resource_created' AND json_extract(payload, '$.data.type') IN (SELECT value FROM json_each(?))`;
const templateResourceMatches = `EXISTS (
  SELECT 1 FROM json_each(templates.data_json, '$.objects') AS object
  WHERE json_extract(object.value, '$.kind') IN (SELECT value FROM json_each(?))
)`;

function splitScope(scope: string): { resources: string[]; contracts: string[] } {
  const members = JSON.parse(scope) as string[];
  const resources: string[] = [], contracts: string[] = [];
  for (const member of members) {
    if (member.startsWith("resource:")) resources.push(member.slice("resource:".length));
    else if (member.startsWith("data:")) contracts.push(member.slice("data:".length));
  }
  return { resources, contracts };
}

export const resourceStateStorage: WorkspacePluginStorage<"resource-state"> = {
  kind: "resource-state",
  hasRows(db, _pluginId, scope) {
    const { resources, contracts } = splitScope(scope);
    if (resources.length) {
      const resourceJson = JSON.stringify(resources);
      if (db.prepare(`SELECT 1 FROM session_nodes WHERE ${resourceCreatedMatches} LIMIT 1`).get(resourceJson)
        || db.prepare(`SELECT 1 FROM templates WHERE ${templateResourceMatches} LIMIT 1`).get(resourceJson)) {
        return true;
      }
    }
    if (contracts.length) {
      const contractJson = JSON.stringify(contracts);
      if (db.prepare(`SELECT 1 FROM session_data WHERE ${currentDataMatches} LIMIT 1`).get(contractJson)
        || db.prepare(`SELECT 1 FROM templates WHERE ${templateCurrentDataMatches} LIMIT 1`).get(contractJson)) {
        return true;
      }
    }
    return false;
  },
};

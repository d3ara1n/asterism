import { defineStorage } from "@asterism-app/sdk/runtime";
import { jsonSchema } from "@asterism-app/sdk/contracts";
import { z } from "zod";
import { messagingDatabaseStorage, messagingHistoryStorage } from "./storage/messaging.ts";
import { agentToolHistoryStorage } from "./storage/agent-tool-history.ts";
import { meshStorage } from "./storage/mesh.ts";
import { noteStorage } from "./storage/note.ts";

const settingsV2 = z.object({
  paradigm: z.object({
    agents: z.array(z.object({ overrides: z.record(z.string(), jsonSchema) }).catchall(jsonSchema)),
  }).catchall(jsonSchema).optional(),
}).catchall(jsonSchema);

/** Storage entry point for the built-in plugin, with the same shape as an external plugin's manifest `asterism.storage`; imports no business runtime. */
export default defineStorage([
  { kind: "json", path: ".asterism/config.json", version: 4, migrations: {
    2(data) {
      const settings = settingsV2.parse(data);
      for (const agent of settings.paradigm?.agents ?? []) {
        // maxTurns limited workbench Agents; subagent budgets are a separate setting and start from their defaults.
        const { tools: _tools, excludeTools: _exclude, subagentRoles: _delegates, fallbackRole: _fallback, maxTurns: _turns, ...overrides } = agent.overrides;
        agent.overrides = overrides;
      }
      return settings;
    },
    3(data) {
      const settings = settingsV2.parse(data);
      for (const agent of settings.paradigm?.agents ?? []) {
        const { budget, ...overrides } = agent.overrides;
        agent.overrides = budget === undefined ? overrides : { ...overrides, subagent: { budget } };
      }
      return settings;
    },
  } },
  messagingDatabaseStorage,
  messagingHistoryStorage,
  agentToolHistoryStorage,
  meshStorage,
  noteStorage,
]);

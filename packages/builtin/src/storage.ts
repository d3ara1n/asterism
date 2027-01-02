import { defineStorage } from "@asterism-app/sdk/runtime";
import { jsonSchema } from "@asterism-app/sdk/contracts";
import { z } from "zod";
import { messagingDatabaseStorage, messagingHistoryStorage } from "./storage/messaging.ts";
import { agentToolHistoryStorage } from "./storage/agent-tool-history.ts";
import { checkpointStorage, pruningStorage } from "./storage/checkpoints.ts";
import { delegationStorage } from "./storage/subagent-activity.ts";
import { meshStorage } from "./storage/mesh.ts";
import { noteStorage } from "./storage/note.ts";

const settingsV2 = z.object({
  paradigm: z.object({
    agents: z.array(z.object({ overrides: z.record(z.string(), jsonSchema) }).catchall(jsonSchema)),
  }).catchall(jsonSchema).optional(),
}).catchall(jsonSchema);

const settingsV4 = z.object({
  paradigm: z.object({
    defaultAgentId: z.string().optional(),
    roles: z.array(z.object({ overrides: z.record(z.string(), jsonSchema) }).catchall(jsonSchema)),
    agents: z.array(z.object({ overrides: z.record(z.string(), jsonSchema) }).catchall(jsonSchema)),
  }).catchall(jsonSchema).optional(),
}).catchall(jsonSchema);

/** Storage entry point for the built-in plugin, with the same shape as an external plugin's manifest `asterism.storage`; imports no business runtime. */
export default defineStorage([
  { kind: "json", path: ".asterism/config.json", version: 9, migrations: {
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
    4(data) {
      const settings = settingsV4.parse(data);
      if (!settings.paradigm) return settings;
      return {
        ...settings,
        paradigm: {
          ...settings.paradigm,
          // Saved configurations predating the default preference started conversations with worker.
          defaultAgentId: settings.paradigm.defaultAgentId ?? "worker",
          roles: settings.paradigm.roles.map(({ builtin: _builtin, overrides: { hidden: _hidden, ...overrides }, ...role }) => ({
            ...role, overrides,
          })),
          agents: settings.paradigm.agents.map(({ builtin: _builtin, ...agent }) => agent),
        },
      };
    },
    5(data) {
      return { ...z.record(z.string(), jsonSchema).parse(data), runningSendMode: "follow" };
    },
    6(data) {
      return { ...z.record(z.string(), jsonSchema).parse(data), inputPrediction: true };
    },
    7(data) {
      return { ...z.record(z.string(), jsonSchema).parse(data), executionIndicator: "orbit" };
    },
    8(data) {
      // V8 inherited general only when the entire paradigm was absent. An existing selection may be worker.
      return {
        showCallDetails: true, autoExpand: true, autoCollapse: true,
        paradigm: { defaultAgentId: "general", roles: [], agents: [] },
        savedText: [],
        ...z.record(z.string(), jsonSchema).parse(data),
      };
    },
  } },
  messagingDatabaseStorage,
  messagingHistoryStorage,
  agentToolHistoryStorage,
  checkpointStorage,
  pruningStorage,
  delegationStorage,
  meshStorage,
  noteStorage,
]);

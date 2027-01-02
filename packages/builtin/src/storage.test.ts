import { expect, it } from "vitest";
import storage from "./storage.ts";
import { BuiltinSettings } from "./settings/contract.ts";
import { resolveParadigmConfiguration } from "./configuration/state.ts";

const configuration = storage.find(item => item.kind === "json")!;
if (configuration.kind !== "json") throw new Error("Missing configuration storage.");

function upgrade(version: number, data: unknown) {
  for (; version < configuration.version; version++) data = configuration.migrations[version]!(data);
  return data;
}

// Old overrides must retain their values and inheritance rather than fail decoding and fall back to defaults.
it("moves version 3 budget overrides into subagent settings while preserving unrelated overrides", () => {
  const previous = {
    autoExpand: false,
    autoCollapse: true,
    paradigm: {
      roles: [{ id: "default", builtin: true, overrides: { thinking: "high" } }],
      agents: [
        { id: "worker", builtin: true, overrides: { systemPrompt: "  User instructions\n", budget: { maxRequests: 17 }, enabled: false, examples: [] } },
        { id: "custom", builtin: false, overrides: { budget: { maxDurationSeconds: 75 }, description: "Custom role" } },
        { id: "explorer", builtin: true, overrides: {} },
      ],
    },
  };
  const migrated = configuration.migrations[3]!(previous);
  expect(migrated).toEqual({
    autoExpand: false,
    autoCollapse: true,
    paradigm: {
      roles: [{ id: "default", builtin: true, overrides: { thinking: "high" } }],
      agents: [
        { id: "worker", builtin: true, overrides: { systemPrompt: "  User instructions\n", subagent: { budget: { maxRequests: 17 } }, enabled: false, examples: [] } },
        { id: "custom", builtin: false, overrides: { subagent: { budget: { maxDurationSeconds: 75 } }, description: "Custom role" } },
        { id: "explorer", builtin: true, overrides: {} },
      ],
    },
  });
  const effective = resolveParadigmConfiguration(BuiltinSettings.schema.parse(upgrade(4, migrated)).paradigm);
  expect(effective.agents.find(agent => agent.id === "worker")).toMatchObject({
    systemPrompt: "  User instructions\n", subagent: { budget: { maxRequests: 17, maxDurationSeconds: 2400 } },
  });
  expect(effective.agents.find(agent => agent.id === "custom")).toMatchObject({ subagent: { budget: { maxRequests: 4096, maxDurationSeconds: 75 } } });
  expect(previous.paradigm.agents[0]!.overrides).toHaveProperty("budget", { maxRequests: 17 });
});

// Removing obsolete Agent fields must not reset model assignments or unrelated customized settings.
it("removes Agent policies and the workbench request limit while preserving role models, prompts, and presentation settings", () => {
  const previous = {
    autoExpand: false, autoCollapse: true,
    paradigm: {
      roles: [{ id: "default", builtin: true, overrides: { model: "provider/model", thinking: "high" } }],
      agents: [{ id: "custom", builtin: false, overrides: {
        systemPrompt: "Investigate the supplied task.", modelRole: "default", maxTurns: 7, enabled: false,
        tools: ["read"], excludeTools: null, subagentRoles: ["explorer"], fallbackRole: "fast",
      } }],
    },
  };
  const migrated = configuration.migrations[2]!(previous);
  expect(migrated).toEqual({
    autoExpand: false, autoCollapse: true,
    paradigm: {
      roles: [{ id: "default", builtin: true, overrides: { model: "provider/model", thinking: "high" } }],
      agents: [{ id: "custom", builtin: false, overrides: {
        systemPrompt: "Investigate the supplied task.", modelRole: "default", enabled: false,
      } }],
    },
  });
  expect(configuration.migrations[3]!(migrated)).toEqual(migrated);
  expect(previous.paradigm.agents[0]!.overrides.tools).toEqual(["read"]);
});

it("strips persisted builtin flags and retired role visibility while backfilling missing defaultAgentId to worker", () => {
  const previous = {
    autoExpand: false,
    paradigm: {
      roles: [
        { id: "utility", builtin: true, overrides: { hidden: true, model: "provider/utility", thinking: "low" } },
        { id: "fast", builtin: false, overrides: { enabled: false, model: "provider/fast" } },
        { id: "custom-role", builtin: true, overrides: { model: "provider/custom" } },
      ],
      agents: [
        { id: "explorer", builtin: false, overrides: { enabled: false, systemPrompt: "Custom exploration" } },
        { id: "custom-agent", builtin: true, overrides: { description: "Custom agent" } },
      ],
    },
  };
  const migrated = configuration.migrations[4]!(previous);
  expect(migrated).toEqual({
    autoExpand: false,
    paradigm: {
      defaultAgentId: "worker",
      roles: [
        { id: "utility", overrides: { model: "provider/utility", thinking: "low" } },
        { id: "fast", overrides: { enabled: false, model: "provider/fast" } },
        { id: "custom-role", overrides: { model: "provider/custom" } },
      ],
      agents: [
        { id: "explorer", overrides: { enabled: false, systemPrompt: "Custom exploration" } },
        { id: "custom-agent", overrides: { description: "Custom agent" } },
      ],
    },
  });
  const effective = resolveParadigmConfiguration(BuiltinSettings.schema.parse(upgrade(5, migrated)).paradigm);
  expect(effective.defaultAgentId).toBe("worker");
  expect(effective.roles.find(role => role.id === "fast")).toMatchObject({ builtin: true, enabled: false, model: "provider/fast" });
  expect(effective.roles.find(role => role.id === "custom-role")).toMatchObject({ builtin: false, model: "provider/custom" });
  expect(effective.agents.find(agent => agent.id === "explorer")).toMatchObject({ builtin: true, enabled: false, systemPrompt: "Custom exploration" });
  expect(effective.agents.find(agent => agent.id === "custom-agent")).toMatchObject({ builtin: false, description: "Custom agent" });
  expect(previous.paradigm.roles[0]).toHaveProperty("builtin", true);
  expect(previous.paradigm.roles[0]!.overrides).toHaveProperty("hidden", true);

  const explicit = configuration.migrations[4]!({
    paradigm: { defaultAgentId: "custom", roles: [], agents: [] },
  });
  expect(explicit).toEqual({ paradigm: { defaultAgentId: "custom", roles: [], agents: [] } });
});

it("writes inherited preferences and the default paradigm into the migrated document", () => {
  expect(upgrade(2, { autoCollapse: false })).toEqual({
    runningSendMode: "follow", inputPrediction: true, executionIndicator: "orbit",
    showCallDetails: true, autoExpand: true, autoCollapse: false,
    paradigm: { defaultAgentId: "general", roles: [], agents: [] },
    savedText: [],
  });
});

it("keeps next-turn delivery and existing conversation preferences when upgrading version 5", () => {
  const previous = { autoExpand: false, showCallDetails: false, savedText: [{ id: "review", name: "Review", content: "Check my changes." }] };
  const settings = upgrade(5, previous);
  expect(settings).toMatchObject({ ...previous, runningSendMode: "follow", autoCollapse: true });
});

it("enables input prediction without changing the user's delivery mode on upgrade", () => {
  const previous = { runningSendMode: "steer", autoCollapse: false };
  expect(configuration.migrations[6]!(previous)).toEqual({ ...previous, inputPrediction: true });
});

it("adds the orbit indicator without resetting a customized version 7 conversation", () => {
  const previous = { runningSendMode: "steer", inputPrediction: false, autoExpand: false };
  expect(upgrade(7, previous)).toMatchObject({ ...previous, executionIndicator: "orbit" });
});

it("keeps a custom default Agent and role overrides when filling missing version 8 preferences", () => {
  const paradigm = {
    defaultAgentId: "custom",
    roles: [{ id: "fast", overrides: { model: "provider/fast" } }],
    agents: [{ id: "custom", overrides: { modelRole: "fast" } }],
  };
  const previous = { runningSendMode: "steer", inputPrediction: false, executionIndicator: "breath", paradigm };
  expect(upgrade(8, previous)).toMatchObject({ ...previous, showCallDetails: true, savedText: [] });
});

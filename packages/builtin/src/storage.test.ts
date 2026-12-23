import { expect, it } from "vitest";
import storage from "./storage.ts";
import { BuiltinSettings } from "./settings/contract.ts";
import { resolveParadigmConfiguration } from "./configuration/state.ts";

const configuration = storage.find(item => item.kind === "json")!;
if (configuration.kind !== "json") throw new Error("Missing configuration storage.");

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
  const current = configuration.migrations[6]!(configuration.migrations[5]!(configuration.migrations[4]!(migrated)));
  const effective = resolveParadigmConfiguration(BuiltinSettings.schema.parse(current).paradigm);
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
  const current = configuration.migrations[6]!(configuration.migrations[5]!(migrated));
  const effective = resolveParadigmConfiguration(BuiltinSettings.schema.parse(current).paradigm);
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

it("preserves saved settings that inherit the entire default paradigm", () => {
  expect(configuration.migrations[2]!({ autoExpand: false })).toEqual({ autoExpand: false });
  expect(configuration.migrations[3]!({ autoExpand: false })).toEqual({ autoExpand: false });
  expect(configuration.migrations[4]!({ autoExpand: false })).toEqual({ autoExpand: false });
});

it("keeps next-turn delivery and existing conversation preferences when upgrading version 5", () => {
  const previous = { autoExpand: false, showCallDetails: false, savedText: [{ id: "review", name: "Review", content: "Check my changes." }] };
  const settings = BuiltinSettings.schema.parse(configuration.migrations[6]!(configuration.migrations[5]!(previous)));
  expect(settings).toMatchObject({ ...previous, runningSendMode: "follow" });
});

it("keeps island model calls opt-in while enabling prediction and preserving the delivery mode on upgrade", () => {
  const previous = { runningSendMode: "steer", autoCollapse: false };
  expect(configuration.migrations[6]!(previous)).toEqual({ ...previous, inputPrediction: true, islandSummaries: false });
});

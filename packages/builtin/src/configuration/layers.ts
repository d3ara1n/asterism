import type { ParadigmSnapshot } from "./contract.ts";
import {
  defaultAgentPreset, agentSchema, agentOverridesSchema, modelRoleSchema, modelRoleOverridesSchema,
  type AgentConfiguration, type AgentOverrides, type ModelRoleOverrides,
} from "@asterism-app/builtin-api/contracts";
import { defaultAgents, defaultRoles } from "./defaults.ts";

type ConfigurationIdentity = { id: string; builtin: boolean };
export type RoleConfigurationEntry = ConfigurationIdentity & { overrides: ModelRoleOverrides };
export type AgentConfigurationEntry = ConfigurationIdentity & { overrides: AgentOverrides };

export const configurationDefaults: ParadigmSnapshot["defaults"] = {
  roles: Object.fromEntries(defaultRoles.map(({ id, builtin: _builtin, ...value }) => [id, value])),
  agents: Object.fromEntries(defaultAgents.map(({ id, builtin: _builtin, ...value }) => [id, value])),
};

export function normalizeOverrides<T extends ModelRoleOverrides | AgentOverrides>(value: T): T {
  return normalizeFields(value) as T;
}

function normalizeFields(value: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]): [string, unknown][] => {
    if (item === undefined || (typeof item === "string" && item.trim() === "")) return [];
    // Nested settings override individually; an object without fields overrides nothing.
    if ((key === "subagent" || key === "budget") && item && typeof item === "object") {
      const fields = Object.entries(normalizeFields(item));
      return fields.length ? [[key, Object.fromEntries(fields)]] : [];
    }
    return [[key, item]];
  }));
}

type AgentBase = Omit<AgentConfiguration, "id" | "builtin">;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const cleanList = (items: string[]) => [...new Set(items.map(item => item.trim()).filter(Boolean))];

/** Edits and imports store only differences from the destination role's defaults. */
export function normalizeAgentOverrides(draft: AgentOverrides, base: AgentBase): AgentOverrides {
  const { subagent, resources, excludeResources, ...fields } = draft;
  const result: AgentOverrides = {};
  for (const [key, raw] of Object.entries(fields)) {
    if (raw === undefined || (typeof raw === "string" && !raw.trim())) continue;
    const value = Array.isArray(raw) ? cleanList(raw) : raw;
    if (!same(value, base[key as keyof AgentBase])) Object.assign(result, { [key]: value });
  }
  if (subagent) {
    const budget = Object.fromEntries(Object.entries(subagent.budget ?? {})
      .filter(([field, item]) => item !== undefined && item !== base.subagent.budget[field as keyof typeof base.subagent.budget]));
    const instructions = subagent.instructions;
    const settings = {
      ...(instructions?.trim() && instructions !== base.subagent.instructions ? { instructions } : {}),
      ...(Object.keys(budget).length ? { budget } : {}),
    };
    if (Object.keys(settings).length) result.subagent = settings;
  }
  if (resources !== undefined || excludeResources !== undefined) {
    const policy = { resources: resources ? cleanList(resources) : null, excludeResources: excludeResources ? cleanList(excludeResources) : null };
    if (!same(policy.resources, base.resources) || !same(policy.excludeResources, base.excludeResources))
      Object.assign(result, policy);
  }
  return result;
}

/** Built-in entries inherit their own defaults; custom and new entries inherit only behavior fields from a fixed baseline, and users supply their identities. */
export const roleBaseId = (role?: ConfigurationIdentity) => role?.builtin ? role.id : "default";
export const agentBaseId = (agent?: ConfigurationIdentity) => agent?.builtin ? agent.id : defaultAgentPreset;
export function resolveRoleConfiguration(role: RoleConfigurationEntry, defaults = configurationDefaults) {
  const overrides = modelRoleOverridesSchema.parse(role.overrides);
  const base = roleBaseId(role);
  const inherited = defaults.roles[base];
  if (!inherited) throw new Error("Built-in role definition is unavailable.");
  return modelRoleSchema.parse({
    ...inherited, ...overrides,
    id: role.id, builtin: role.builtin,
  });
}
export function resolveAgentConfiguration(agent: AgentConfigurationEntry, defaults = configurationDefaults) {
  const overrides = agentOverridesSchema.parse(agent.overrides);
  const base = agentBaseId(agent);
  const inherited = defaults.agents[base];
  if (!inherited) throw new Error("Built-in agent definition is unavailable.");
  // The two lists form one policy; overriding either clears the inherited opposite list.
  const policy = overrides.resources !== undefined || overrides.excludeResources !== undefined
    ? { resources: overrides.resources ?? null, excludeResources: overrides.excludeResources ?? null } : {};
  return agentSchema.parse({
    ...inherited, ...overrides, ...policy,
    subagent: { ...inherited.subagent, ...overrides.subagent,
      budget: { ...inherited.subagent.budget, ...overrides.subagent?.budget } },
    id: agent.id, builtin: agent.builtin,
  });
}

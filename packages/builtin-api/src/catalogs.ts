import { modelReference, resolveModelSelection, type CatalogLanguageModel, type LanguageModelCatalogSnapshot } from "@asterism-app/sdk/contracts";
import type { AgentConfiguration, AgentSelection, ModelRole } from "./configuration.ts";

type CatalogRole = Pick<ModelRole, "id" | "enabled" | "model" | "thinking">;

/** Builtin combines host model metadata with its own effective configuration. */
export interface ModelConfigurationSnapshot extends LanguageModelCatalogSnapshot {
  roles: CatalogRole[];
  agents: AgentConfiguration[];
}
export type { CatalogLanguageModel } from "@asterism-app/sdk/contracts";

/** Only the model is inherited from the enabled default role. Keep references intact for display even when a role is unavailable. */
export function resolveModelRoleSelection(
  roles: readonly CatalogRole[],
  roleId: string,
  overrides: Partial<Pick<AgentSelection, "model" | "thinking">> = {},
) {
  const role = roles.find(item => item.id === roleId);
  const selection = resolveModelSelection(role, overrides);
  if (role?.enabled && role.id !== "default" && selection.model === null) {
    selection.model = roles.find(item => item.id === "default" && item.enabled)?.model ?? null;
  }
  return { ...selection, enabled: role?.enabled ?? false };
}

export function resolveCatalogModel<M extends CatalogLanguageModel>(snapshot: Omit<ModelConfigurationSnapshot, "languageModels"> & { languageModels: M[] }, reference: string | null): M | null {
  return snapshot.languageModels.find(model => model.enabled && modelReference(model) === reference
    && snapshot.languageModelProviders.some(provider => provider.id === model.providerId && provider.enabled)) ?? null;
}
export function resolveAgentModel<M extends CatalogLanguageModel>(snapshot: Omit<ModelConfigurationSnapshot, "languageModels"> & { languageModels: M[] }, selection: { agent: string | null; model: string | null }): M | null {
  return resolveAgentModelSelection(snapshot, { ...selection, thinking: null }).model;
}

/** Display resolution against the current catalogs; preserves raw overrides and invalid references, while requests independently use the configuration at their boundaries. */
export function resolveAgentModelSelection<M extends CatalogLanguageModel>(
  snapshot: Omit<ModelConfigurationSnapshot, "languageModels"> & { languageModels: M[] },
  selection: Omit<AgentSelection, "agent"> & { agent: string | null },
) {
  const agent = snapshot.agents.find(item => item.id === selection.agent && item.enabled);
  const resolved = resolveModelRoleSelection(snapshot.roles, agent?.modelRole ?? "default", selection);
  return {
    reference: resolved.model,
    model: agent && resolved.enabled ? resolveCatalogModel(snapshot, resolved.model) : null,
    thinking: resolved.thinking,
  };
}

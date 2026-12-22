import type { ModelProviderInput, ProviderModel } from "../shared/configuration.ts";
import { mergeModelCompatibility, type CustomThinkingBudgets, type CustomThinkingLevels } from "../shared/model-compatibility.ts";

type Target = { provider: Pick<ModelProviderInput, "compatibility">; model: Pick<ProviderModel, "compatibility"> };

/** Resolve both layers once per request. A model entry replaces the whole provider entry. */
export function compatibility(target: Target) {
  const entries = new Map(mergeModelCompatibility(target.provider.compatibility, target.model.compatibility)
    .map(entry => [entry.id, "value" in entry ? entry.value : undefined]));
  const value = <T>(id: string) => entries.get(id) as T | undefined;
  return {
    has: (id: string) => entries.has(id), value,
    levels: value<CustomThinkingLevels>("customThinkingLevels") ?? {},
    budgets: value<CustomThinkingBudgets>("customThinkingBudgets") ?? {},
  };
}
export type Compatibility = ReturnType<typeof compatibility>;

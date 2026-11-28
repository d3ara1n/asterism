import {
  thinkingLevels, modelReference, estimateUsageCost,
} from "@asterism-app/sdk/contracts";
import { type CatalogLanguageModel } from "@asterism-app/builtin-api/contracts";
import type { DiagnosticRequest } from "./history.ts";

/** Scope stores the actual model identity: provider ID, protocol, base URL, and upstream model ID. */
export function recordedScope(modelScope: string | null): readonly [providerId: string, protocol: string, baseUrl: string, modelId: string] | null {
  if (!modelScope) return null;
  let scope: unknown;
  try { scope = JSON.parse(modelScope); } catch { return null; }
  return Array.isArray(scope) && scope.length === 4 && scope.every(value => typeof value === "string")
    ? scope as [string, string, string, string] : null;
}

/** Older records with only an expression require a unique match, without arbitrarily stripping colons from model names. */
export function diagnosticModel<M extends Pick<CatalogLanguageModel, "providerId" | "modelId">>(request: Pick<DiagnosticRequest, "model" | "modelScope">, models: readonly M[]): M | null {
  const scope = recordedScope(request.modelScope);
  if (scope) return models.find(model => model.providerId === scope[0] && model.modelId === scope[3]) ?? null;
  const matches = models.filter(model => request.model === modelReference(model)
    || thinkingLevels.some(level => request.model === `${modelReference(model)}:${level}`));
  return matches.length === 1 ? matches[0]! : null;
}

export { estimateUsageCost };

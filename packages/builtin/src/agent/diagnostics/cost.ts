import { estimateUsageCost } from "@asterism-app/sdk/contracts";
import { type CatalogLanguageModel } from "@asterism-app/builtin-api/contracts";
import type { DiagnosticRequest } from "./history.ts";
import { recordedScope } from "../model-identity.ts";
export { recordedScope } from "../model-identity.ts";

export function diagnosticModel<M extends Pick<CatalogLanguageModel, "providerId" | "modelId">>(request: Pick<DiagnosticRequest, "model" | "modelScope">, models: readonly M[]): M | null {
  const scope = recordedScope(request.modelScope);
  return scope ? models.find(model => model.providerId === scope[0] && model.modelId === scope[3]) ?? null : null;
}

export { estimateUsageCost };

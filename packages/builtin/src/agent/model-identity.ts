import { z } from "zod";
import { builtin } from "@asterism-app/builtin-api/contracts";

/** Maintenance doesn't have a response block to carry its provider identity. */
export const MaintenanceSource = builtin.data("agent.maintenance-source", z.object({ scope: z.string() }));

/** Scope stores the actual model identity: provider ID, protocol, base URL, and upstream model ID. */
export function recordedScope(modelScope: string | null): readonly [providerId: string, protocol: string, baseUrl: string, modelId: string] | null {
  if (!modelScope) return null;
  let scope: unknown;
  try { scope = JSON.parse(modelScope); } catch { return null; }
  return Array.isArray(scope) && scope.length === 4 && scope.every(value => typeof value === "string")
    ? scope as [string, string, string, string] : null;
}

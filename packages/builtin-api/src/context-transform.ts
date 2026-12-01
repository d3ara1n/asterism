import { defineModule, implementTransformer, PluginApiError, type PluginContext } from "@asterism-app/sdk/runtime";
import { AgentContextProjection, type AgentContextUnit, type AgentContextRequest } from "./context-projection.ts";
export type { AgentContextUnit, AgentContextRequest, AgentContextItem } from "./context-projection.ts";

/** Module shorthand for a single AgentContextProjection contribution. */
export function defineAgentContextTransform(definition: { id: string; transform(projection: readonly AgentContextUnit[], request: AgentContextRequest): readonly AgentContextUnit[] }) {
  return defineModule(() => ({ transformers: [implementTransformer(AgentContextProjection, definition)] }));
}

function validUnit(unit: AgentContextUnit): boolean {
  if (!Array.isArray(unit.items) || !unit.items.length) return false;
  const calls = new Map<string, string>();
  for (const { item } of unit.items) {
    if (item.kind === "output") for (const part of item.parts) {
      if (part.kind !== "toolcall") continue;
      if (calls.has(part.callId)) return false;
      calls.set(part.callId, part.name);
    }
    if (item.kind === "result") {
      if (calls.get(item.callId) !== item.name || !item.outcome.model.length) return false;
      calls.delete(item.callId);
    }
  }
  return calls.size === 0;
}

export function captureAgentContextTransforms(plugin: Pick<PluginContext, "transformers">) {
  const entries = plugin.transformers.capture(AgentContextProjection);
  if (!entries.length) return null;
  return (base: readonly AgentContextUnit[], request: AgentContextRequest): readonly AgentContextUnit[] => {
    let projection = structuredClone(base);
    for (const { id, transform } of entries) {
      const next = transform(projection, request);
      if (!Array.isArray(next) || !next.every(validUnit))
        throw new PluginApiError("invalid_argument", "Invalid Agent context projection from " + id + ". Tool calls and results must remain paired within a unit.");
      projection = next;
    }
    return projection;
  };
}

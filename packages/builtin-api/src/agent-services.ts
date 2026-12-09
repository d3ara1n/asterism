import type { ResourceRef, TransformerDirectory } from "@asterism-app/sdk/contracts";
import { PluginApiError, type PluginContext } from "@asterism-app/sdk/runtime";
import type { PeekClient } from "./peek.ts";

/** Agent defaults and resource operations for trusted plugins; resource operations take authorized references. */
export interface AgentServices {
  /** Current default configuration ID for new conversations, read on access. The configuration may be disabled or missing; this does not select a model or change existing Agents. */
  readonly defaultAgentId: string;
  describe(target: ResourceRef): { type: string };
  peek(target: ResourceRef): PeekClient;
}
const services = new WeakMap<TransformerDirectory, AgentServices>();

export function registerAgentServices(plugin: PluginContext, value: AgentServices): void {
  if (services.has(plugin.transformers)) throw new PluginApiError("conflict", "Agent services are already registered.");
  services.set(plugin.transformers, value);
  plugin.lifetime.signal.addEventListener("abort", () => services.delete(plugin.transformers), { once: true });
}

export function agentServices(plugin: PluginContext): AgentServices {
  plugin.lifetime.signal.throwIfAborted();
  const value = services.get(plugin.transformers);
  if (!value) throw new PluginApiError("unavailable", "Agent services are unavailable.");
  return value;
}

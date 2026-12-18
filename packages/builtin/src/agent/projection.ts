import type { ModelItem } from "@asterism-app/sdk/contracts";
import { PluginApiError, type SessionSnapshot } from "@asterism-app/sdk/runtime";
import { contextMessages, ContextProjectionError, projectAgentContext as project, type CheckpointSelection, type AgentContext } from "./context-projection.ts";

export { contextMessages, type AgentContext, type ContextGroup } from "./context-projection.ts";

/** Background entry point: projection rules are in context-projection.ts; corrupt history is reported to callers as plugin errors. */
export function projectAgentContext(snapshot: Pick<SessionSnapshot, "records">, agentId: string, selection?: CheckpointSelection): AgentContext {
  try { return project(snapshot, agentId, selection); }
  catch (error) {
    if (error instanceof ContextProjectionError) throw new PluginApiError("invalid_argument", error.message);
    throw error;
  }
}
export function projectForAgent(snapshot: Pick<SessionSnapshot, "records">, agentId: string): ModelItem[] {
  return contextMessages(projectAgentContext(snapshot, agentId));
}

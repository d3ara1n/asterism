import { PluginApiError, type SessionSnapshot } from "@asterism-app/sdk/runtime";
import { ContextProjectionError, projectAgentContext as project, type CheckpointSelection, type AgentContext } from "./context-projection.ts";

export { contextMessages, type AgentContext, type ContextGroup } from "./context-projection.ts";

/** Background entry point: projection rules are in context-projection.ts; corrupt history is reported to callers as plugin errors. */
export function projectAgentContext(snapshot: Pick<SessionSnapshot, "records">, resourceId: string, selection?: CheckpointSelection, group: string | null = null): AgentContext {
  try { return project(snapshot, resourceId, selection, group); }
  catch (error) {
    if (error instanceof ContextProjectionError) throw new PluginApiError("invalid_argument", error.message);
    throw error;
  }
}

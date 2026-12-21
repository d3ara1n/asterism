import type { ModelItem } from "@asterism-app/sdk/contracts";
import { PluginApiError, type ToolCaller } from "@asterism-app/sdk/runtime";
import type { AgentToolContext } from "@asterism-app/builtin-api/runtime";
import { captureRecall } from "./context-pruning.ts";
import type { AgentContext } from "./context-projection.ts";

/** The conversation and its projected input are fixed for the whole batch, including script calls. */
interface AgentRequest {
  agentId: string;
  state: AgentToolContext["state"];
  timeline: AgentContext;
  contextUsage: AgentToolContext["contextUsage"];
  recallIndex?: ReturnType<typeof captureRecall>;
  messages: readonly ModelItem[];
}

export class AgentRequests {
  private readonly active = new Map<string, AgentRequest>();

  private read(id: string) {
    const request = this.active.get(id);
    if (!request) throw new PluginApiError("unavailable", "The Agent request has ended.");
    return request;
  }

  current({ executionId }: Pick<ToolCaller, "executionId">): AgentToolContext | undefined {
    if (!executionId || !this.active.has(executionId)) return undefined;
    const { agentId, state, contextUsage } = this.read(executionId);
    return {
      id: agentId, state: { ...state }, contextUsage: { ...contextUsage },
      timeline: {
        snapshot: () => {
          const { path, checkpoint } = this.read(executionId).timeline;
          // The history reader can include positions preceding the cut for boundary validation.
          const start = checkpoint ? path.findIndex(entry => entry.id === checkpoint.data.keptFrom) : 0;
          return structuredClone({ path: path.slice(start), checkpoint });
        },
        recall: ref => {
          const request = this.read(executionId);
          request.recallIndex ??= captureRecall(request.timeline, request.messages);
          const block = request.recallIndex.get(ref)?.block;
          if (!block) return undefined;
          if (block.kind !== "toolcall" || !block.input || !block.outcome)
            throw new Error("The removed tool exchange is incomplete.");
          return structuredClone({ ref, name: block.name, input: block.input, outcome: block.outcome.kind, result: block.outcome.model });
        },
      },
    };
  }

  async run<T>(id: string, request: AgentRequest, execute: () => Promise<T>): Promise<T> {
    this.active.set(id, request);
    try { return await execute(); }
    finally { this.active.delete(id); }
  }
}

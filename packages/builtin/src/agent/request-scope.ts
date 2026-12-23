import type { ModelFilePart, ModelItem } from "@asterism-app/sdk/contracts";
import { PluginApiError, type ToolCaller } from "@asterism-app/sdk/runtime";
import type { AgentIdentity, AgentToolContext } from "@asterism-app/builtin-api/runtime";
import { captureRecall } from "./context-pruning.ts";
import type { AgentContext } from "./context-projection.ts";

/** The conversation and its projected input are fixed for the whole batch, including script calls. */
interface AgentRequest {
  identity: AgentIdentity;
  timelineId: string;
  state: AgentToolContext["state"];
  timeline: AgentContext;
  contextUsage: AgentToolContext["contextUsage"];
  recallIndex?: ReturnType<typeof captureRecall>;
  messages: readonly ModelItem[];
  removed: ReadonlyMap<string, ModelFilePart>;
}

export class AgentRequests {
  private readonly active = new Map<string, AgentRequest>();

  private read(requestId: string) {
    const request = this.active.get(requestId);
    if (!request) throw new PluginApiError("unavailable", "The conversation request has ended.");
    return request;
  }

  recallAttachment({ executionId: requestId }: Pick<ToolCaller, "executionId">, ref: string) {
    if (!requestId) return undefined;
    const part = this.active.get(requestId)?.removed.get(ref);
    return part ? { ref, attachment: structuredClone(part) } : undefined;
  }

  current({ executionId: requestId }: Pick<ToolCaller, "executionId">): AgentToolContext | undefined {
    if (!requestId || !this.active.has(requestId)) return undefined;
    const { identity, timelineId, state, contextUsage } = this.read(requestId);
    return {
      ...identity, timelineId, state: { ...state }, contextUsage: { ...contextUsage },
      timeline: {
        snapshot: () => {
          const { path, checkpoint } = this.read(requestId).timeline;
          return structuredClone({ path, checkpoint });
        },
        recall: ref => {
          const request = this.read(requestId);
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

  async run<T>(requestId: string, request: AgentRequest, execute: () => Promise<T>): Promise<T> {
    this.active.set(requestId, request);
    try { return await execute(); }
    finally { this.active.delete(requestId); }
  }
}

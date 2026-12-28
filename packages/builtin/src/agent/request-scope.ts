import type { AttachmentPosition, RecordedAttachment } from "./recorded-attachment.ts";
import { PluginApiError, type ToolCaller } from "@asterism-app/sdk/runtime";
import type { AgentIdentity, AgentToolContext } from "@asterism-app/builtin-api/runtime";
import type { AgentContext } from "./context-projection.ts";

/** The conversation and its projected input are fixed for the whole batch, including script calls. */
interface AgentRequest {
  identity: AgentIdentity;
  timelineId: string;
  state: AgentToolContext["state"];
  timeline: AgentContext;
  contextUsage: AgentToolContext["contextUsage"];
  removed: readonly RecordedAttachment[];
}

export class AgentRequests {
  private readonly active = new Map<string, AgentRequest>();

  private read(requestId: string) {
    const request = this.active.get(requestId);
    if (!request) throw new PluginApiError("unavailable", "The conversation request has ended.");
    return request;
  }

  recallAttachment({ executionId: requestId }: Pick<ToolCaller, "executionId">, { record, part }: AttachmentPosition) {
    if (!requestId) return undefined;
    const match = this.active.get(requestId)?.removed.find(entry => entry.record === record && entry.part === part);
    return match && structuredClone(match);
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
      },
    };
  }

  async run<T>(requestId: string, request: AgentRequest, execute: () => Promise<T>): Promise<T> {
    this.active.set(requestId, request);
    try { return await execute(); }
    finally { this.active.delete(requestId); }
  }
}

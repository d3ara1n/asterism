import { defineTopLevelTool } from "@asterism-app/sdk/runtime";
import type { AgentRequests } from "../request-scope.ts";
import { contextRecallArgs, ContextRecallResult } from "./contract.ts";

export function createContextRecallTool(agents: Pick<AgentRequests, "recallAttachment">) {
  return defineTopLevelTool({
    id: ContextRecallResult.id, name: "context_recall",
    description: "Read one attachment omitted by the cumulative file budget.",
    guidelines: [
      "Record and part come from the same removed-attachment envelope in the current request. An unavailable pair returns not_found.",
      "The recorded file returns as a new tool result subject to the same attachment budget.",
    ],
    argsSchema: contextRecallArgs,
    resultSchema: ContextRecallResult.schema,
    effect: "read", execution: "parallel",
    async execute(position, { caller, signal }) {
      signal.throwIfAborted();
      const data = agents.recallAttachment(caller, position);
      if (!data) return { kind: "rejected", error: { code: "not_found", message: `No omitted attachment at record ${position.record}, part ${position.part} in this request.` } };
      return { kind: "succeeded", data };
    },
    toModel({ record, part, attachment }) {
      return [{ kind: "text", text: `<recalled-attachment record="${record}" part="${part}"/>` }, attachment];
    },
  });
}

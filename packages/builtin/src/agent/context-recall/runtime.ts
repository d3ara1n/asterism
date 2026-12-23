import { defineTopLevelTool } from "@asterism-app/sdk/runtime";
import type { AgentRequests } from "../request-scope.ts";
import { contextRecallArgs, ContextRecallResult } from "./contract.ts";

export function createContextRecallTool(agents: Pick<AgentRequests, "recallAttachment">) {
  return defineTopLevelTool({
    id: ContextRecallResult.id, name: "context_recall",
    description: "Read one attachment omitted by the cumulative file budget.",
    guidelines: [
      "Each ref belongs to a removed-attachment envelope in the calling Agent's current request. An unavailable ref returns not_found.",
      "The recorded file returns as a new tool result subject to the same attachment budget.",
    ],
    argsSchema: contextRecallArgs,
    resultSchema: ContextRecallResult.schema,
    effect: "read", execution: "parallel",
    async execute({ ref }, { caller, signal }) {
      signal.throwIfAborted();
      const data = agents.recallAttachment(caller, ref);
      if (!data) return { kind: "rejected", error: { code: "not_found", message: `No omitted attachment with ref ${ref} in this request.` } };
      return { kind: "succeeded", data };
    },
    toModel({ ref, attachment }) {
      return [{ kind: "text", text: `<recalled-attachment ref="${ref}"/>` }, attachment];
    },
  });
}

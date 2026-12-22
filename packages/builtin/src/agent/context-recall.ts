import { z } from "zod";
import { modelInputPartSchema, modelInputPartsSchema, toolCallInputSchema } from "@asterism-app/sdk/contracts";
import { defineTopLevelTool } from "@asterism-app/sdk/runtime";
import { builtin } from "@asterism-app/builtin-api/contracts";
import type { AgentRequests } from "./request-scope.ts";
import { escapeAttribute, escapeText } from "./input-message.ts";

const exchangeRef = z.string().regex(/^T[1-9]\d*$/);
const attachmentRef = z.string().regex(/^A[1-9]\d*\.[1-9]\d*$/);
const reference = z.union([exchangeRef, attachmentRef]).describe("Exact ref from a removed-tool-call or removed-attachment envelope in this request.");
const exchange = z.strictObject({
  ref: exchangeRef,
  name: z.string(),
  input: toolCallInputSchema,
  outcome: z.enum(["succeeded", "partial", "rejected", "failed", "cancelled", "unknown"]),
  result: modelInputPartsSchema,
}).describe("The historical tool name, input, outcome status and recorded model-facing result parts.");

const attachment = z.strictObject({ ref: attachmentRef, attachment: modelInputPartSchema.options[1] })
  .describe("The recorded file part of one omitted attachment.");

export function createContextRecallTool(agents: Pick<AgentRequests, "current" | "recallAttachment">) {
  return defineTopLevelTool({
    id: builtin.name("agent.context-recall"), name: "context_recall",
    description: "Read a tool exchange removed by pruning or an attachment omitted by the cumulative file budget.",
    guidelines: [
      "Each ref belongs to a removed-tool-call or removed-attachment envelope in the calling Agent's current request. An unavailable ref returns not_found.",
      "An attachment lookup returns one recorded file as a new tool result, subject to the same attachment budget.",
      "A tool exchange lookup returns the historical name, input and outcome in a recalled-tool-call header followed by the recorded result parts. The original outcome can be a failure.",
      "This is a historical read. The original tool does not run again and the removal remains in effect.",
    ],
    argsSchema: z.strictObject({ ref: reference }).describe("Select one removed tool exchange or attachment by its reference."),
    resultSchema: z.union([exchange, attachment]).describe("A historical tool exchange or a single recorded attachment."), effect: "read", execution: "parallel",
    async execute({ ref }, { caller, signal }) {
      signal.throwIfAborted();
      const data = ref.startsWith("A") ? agents.recallAttachment(caller, ref) : agents.current(caller)?.timeline.recall(ref);
      if (!data) return { kind: "rejected", error: { code: "not_found", message: `No removed tool exchange or attachment with ref ${ref} in this request.` } };
      return { kind: "succeeded", data };
    },
    toModel(data) {
      if ("attachment" in data) return [{ kind: "text", text: `<recalled-attachment ref="${data.ref}"/>` }, data.attachment];
      const { ref, name, input, outcome, result } = data;
      const body = input.kind === "structured" ? JSON.stringify(input.value) : input.text;
      const header = `<recalled-tool-call ref="${ref}" name="${escapeAttribute(name)}" outcome="${outcome}" input-kind="${input.kind}">`;
      return [
        { kind: "text", text: `${header}\n${escapeText(body)}\n</recalled-tool-call>\n<recalled-tool-result>\n` },
        ...result,
        { kind: "text", text: "\n</recalled-tool-result>" },
      ];
    },
  });
}

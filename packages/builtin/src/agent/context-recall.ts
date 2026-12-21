import { z } from "zod";
import { modelInputPartsSchema, toolCallInputSchema } from "@asterism-app/sdk/contracts";
import { defineTopLevelTool } from "@asterism-app/sdk/runtime";
import { builtin } from "@asterism-app/builtin-api/contracts";
import type { AgentServices } from "@asterism-app/builtin-api/runtime";
import { escapeAttribute, escapeText } from "./input-message.ts";

const reference = z.string().regex(/^T[1-9]\d*$/).describe("Exact ref from a removed-tool-call envelope in the current conversation.");
const recalled = z.strictObject({
  ref: reference,
  name: z.string(),
  input: toolCallInputSchema,
  outcome: z.enum(["succeeded", "partial", "rejected", "failed", "cancelled", "unknown"]),
  result: modelInputPartsSchema,
}).describe("The historical tool name, input, outcome status and recorded model-facing result parts.");

export function createContextRecallTool(agents: Pick<AgentServices, "current">) {
  return defineTopLevelTool({
    id: builtin.name("agent.context-recall"), name: "context_recall",
    description: "Read the recorded input and result of a tool call removed by context pruning.",
    guidelines: [
      "Each ref belongs to a removed-tool-call envelope in the calling Agent's current request. An unavailable ref returns not_found.",
      "A successful lookup returns the historical name, input and outcome in a recalled-tool-call header followed by the recorded result parts. The original outcome can be a failure.",
      "This is a historical read. The original tool does not run again and the removal remains in effect.",
    ],
    argsSchema: z.strictObject({ ref: reference }).describe("Select one removed tool exchange by its reference."),
    resultSchema: recalled, effect: "read", execution: "parallel",
    async execute({ ref }, { caller, signal }) {
      signal.throwIfAborted();
      const data = agents.current(caller)?.timeline.recall(ref);
      if (!data) return { kind: "rejected", error: { code: "not_found", message: `No removed tool call with ref ${ref} in this request.` } };
      return { kind: "succeeded", data };
    },
    toModel({ ref, name, input, outcome, result }) {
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

import { z } from "zod";
import { modelInputPartSchema, modelInputPartsSchema, toolCallInputSchema } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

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

export const contextRecallArgs = z.strictObject({ ref: reference }).describe("Select one removed tool exchange or attachment by its reference.");
export const ContextRecallResult = builtin.data("agent.context-recall",
  z.union([exchange, attachment]).describe("A historical tool exchange or a single recorded attachment."));
export type ContextRecallData = z.infer<typeof ContextRecallResult.schema>;

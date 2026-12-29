import { z } from "zod";
import { jsonSchema, type Json } from "./json.ts";
import { contractReferenceSchema, presentationSchema } from "./presentation.ts";
import { modelInputPartsSchema, type ModelInputPart, type ModelRequestPart } from "./model-input.ts";

export const toolResourceSchema = z.strictObject({ id: z.string(), kind: z.string(), title: z.string() });
/** Identity selected for this request; history display must not substitute the current resource or current implementation. */
export const toolInvocationSchema = z.strictObject({
  implementation: contractReferenceSchema.optional(),
  resource: toolResourceSchema.optional(),
  startedAt: z.number().nonnegative().optional(),
  finishedAt: z.number().nonnegative().optional(),
});
export type ToolInvocationInfo = z.infer<typeof toolInvocationSchema>;

const error = z.strictObject({ code: z.string(), message: z.string() });
export const toolCompletionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("succeeded"), data: jsonSchema }),
  z.strictObject({ kind: z.literal("partial"), data: jsonSchema, message: z.string() }),
  z.strictObject({ kind: z.literal("rejected"), data: jsonSchema, error }),
  z.strictObject({ kind: z.literal("failed"), data: jsonSchema, error }),
  z.strictObject({ kind: z.literal("cancelled"), data: jsonSchema, message: z.string() }),
  z.strictObject({ kind: z.literal("unknown"), data: jsonSchema, message: z.string() }),
]);
export const toolRunningResultSchema = z.strictObject({ kind: z.literal("running"), data: jsonSchema });
type WithData<T, D> = T extends unknown ? Omit<T, "data"> & { data: D | null } : never;
export type ToolCompletion<D = Json> = WithData<z.infer<typeof toolCompletionSchema>, D>;
/** Progress and terminal states share the data contract; null means no valid output yet. */
export type ToolResult<D = Json> = { kind: "running"; data: D | null } | ToolCompletion<D>;
/** A terminal result for consumers that need the public data, not the saved outcome. */
export function toolCompletion<D>(result: ToolCompletion<D>): ToolCompletion<D> {
  if ("error" in result) return { kind: result.kind, data: result.data, error: result.error };
  if ("message" in result) return { kind: result.kind, data: result.data, message: result.message };
  return { kind: result.kind, data: result.data };
}

/** Model projection and user input share text | file parts; only success and partial success may carry files. */
/** Reports carry confirmed facts for history consumers and never form part of tool data or model output. */
export const toolReportSchema = presentationSchema.extend({
  resource: toolResourceSchema.optional(),
  partial: z.boolean().optional(),
});
export type ToolReport = z.infer<typeof toolReportSchema>;
export const toolReportsSchema = z.array(toolReportSchema);
const saved = { ...toolInvocationSchema.shape, model: modelInputPartsSchema, reports: toolReportsSchema.optional() };
const [succeeded, partial, rejected, failed, cancelled, unknown] = toolCompletionSchema.options;
export const toolOutcomeSchema = z.discriminatedUnion("kind", [
  succeeded.extend(saved), partial.extend(saved), rejected.extend(saved), failed.extend(saved),
  cancelled.extend(saved), unknown.extend(saved),
]).refine(outcome => outcome.kind === "succeeded" || outcome.kind === "partial" || outcome.model.every(part => part.kind === "text"),
  "Only succeeded or partial tool results can carry files.");
export type ToolOutcome = z.infer<typeof toolOutcomeSchema>;
/** Tool feedback for model requests, separate from history-only reports. */
export type ToolFeedback = ToolCompletion & ToolInvocationInfo & { model: ModelRequestPart[] };
/** Content passed from a tool to the model: a string becomes one text part; file parts reference immutable content staged during execution or already owned by the object. */
export type ToolModelOutput = string | ModelInputPart[];
/** Projection used when a tool declares no toModel: strings are text, other decoded values are JSON text. */
export function defaultToolModel(data: Json): string {
  return typeof data === "string" ? data : JSON.stringify(data);
}

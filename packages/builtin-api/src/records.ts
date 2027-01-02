import { z } from "zod";
import { defineRecord, defineOperationRecord, modelBlockSchema, modelToolCallBlockSchema, modelCompletionSchema, toolOutcomeSchema,
  jsonSchema, languageModelProtocolIds, type Decoded, type SessionRecord } from "@asterism-app/sdk/contracts";
import { builtin } from "./identity.ts";
import { agentMessageSenderSchema } from "./messaging.ts";
import { agentInputPartSchema } from "./input.ts";

/** The record source of an input message is the receiving agent; the communication sender is represented independently by sender. */
export const AgentInputMessage = defineRecord(builtin.name("agent.input-message"), {
  preview: "primary",
  schema: z.object({ parts: z.array(agentInputPartSchema).min(1), startsTurn: z.boolean(), sender: agentMessageSenderSchema }),
});
export const agentResponseBlockSchema = modelBlockSchema.and(z.object({ phantom: z.boolean() }));
export type AgentResponseBlock = z.infer<typeof agentResponseBlockSchema>;
export const Execution = defineRecord(builtin.name("agent.execution"), {
  preview: data => data.block.kind === "text" ? "primary" : data.block.kind === "thinking" ? "omit" : "detail",
  schema: z.strictObject({ type: z.literal("block"), block: agentResponseBlockSchema }),
});
/** Tool inputs keep their model-order position; execution fills the outcome once. */
export const ToolExecution = defineOperationRecord(builtin.name("agent.tool-execution"), {
  preview: "detail",
  input: modelToolCallBlockSchema.extend({ phantom: z.boolean() }).refine(block => !block.complete && block.outcome === null && block.input !== null && block.draft === null,
    "Tool operation input must have complete input and a pending outcome."),
  output: toolOutcomeSchema,
});
export const executionRecordIds = [Execution.id, ToolExecution.id];
/** Read both immutable blocks and tool operations through the same historical block projection.
 * submitted marks a tool call handed to execution; without an outcome its effects are unknown rather than absent. */
export function decodeExecution(record: SessionRecord): Decoded<{ type: "block"; block: AgentResponseBlock; submitted?: true }> | null {
  const operation = ToolExecution.decode(record);
  if (!operation) return Execution.decode(record);
  if (operation.status === "unknown") return operation;
  const { input, output } = operation.data;
  return { status: "known", record, data: { type: "block", submitted: true, block: {
    ...input, complete: output !== null, outcome: output,
  } } };
}
/** Reasons explain removals, not the contents of the original calls. Keys are timeline record IDs. */
export const ContextPruning = defineRecord(builtin.name("agent.context-pruning"), {
  preview: "detail",
  schema: z.strictObject({
    reasons: z.record(z.string().min(1), z.string().trim().min(1)),
    model: z.string().min(1),
    tokensBefore: z.number().nonnegative(),
    completion: modelCompletionSchema,
  }),
});
const checkpointContentSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("summary"), text: z.string().trim().min(1) }),
  z.strictObject({ kind: z.literal("native"), protocol: z.enum(languageModelProtocolIds), payload: jsonSchema,
    text: z.string().optional(), retainedCharacters: z.number().int().positive().optional() }),
]);
export type CheckpointContent = z.infer<typeof checkpointContentSchema>;

/** A checkpoint replaces the prefix through compactedThrough, inclusive. Its own append position can be later. */
export const ContextCheckpoint = defineRecord(builtin.name("agent.context-checkpoint"), {
  preview: "primary",
  schema: z.strictObject({
    content: checkpointContentSchema,
    compactedThrough: z.string().min(1),
    model: z.string().min(1),
    tokensBefore: z.number().nonnegative(),
    completion: modelCompletionSchema,
  }),
});

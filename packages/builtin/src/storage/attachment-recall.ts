import { jsonSchema, type Json } from "@asterism-app/sdk/contracts";
import type { RecordMigrationContext } from "@asterism-app/sdk/runtime";
import { z } from "zod";

function object(value: Json | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

const execution = "asterism.builtin/agent.execution";
const toolExecution = "asterism.builtin/agent.tool-execution";
const recall = "asterism.builtin/agent.attachment-recall";
const v9Arguments = z.strictObject({ ref: z.string().regex(/^A[1-9]\d*\.[1-9]\d*$/) });
// The attachment itself is opaque to this conversion. Keep all its metadata.
const v9Result = v9Arguments.extend({ attachment: z.object({ kind: z.literal("file") }).catchall(jsonSchema) });

/** V9 counted the opening sender envelope and each captured file's address as separate model parts. */
function locate(ref: string, context: RecordMigrationContext) {
  const separator = ref.indexOf(".");
  const record = Number(ref.slice(1, separator)), projected = Number(ref.slice(separator + 1));
  const source = context.recordAt(record);
  const data = object(source?.data);
  if (!source || !data) return null;
  const input = source.contract === "asterism.builtin/agent.input-message";
  const outcome = source.contract === toolExecution ? object(data.output)
    : source.contract === execution ? object(object(data.block)?.outcome) : undefined;
  const parts = input ? data.parts : outcome?.model;
  if (!Array.isArray(parts)) return null;
  let cursor = input && object(data.sender)?.kind !== "user" ? 1 : 0;
  for (const [index, value] of parts.entries()) {
    const part = object(value);
    if (input && part?.kind === "file" && part.ref) cursor++;
    if (++cursor === projected && part?.kind === "file") return { record, part: index + 1 };
  }
  return null;
}

export function migrateAttachmentRecall(contract: string, data: Json, context: RecordMigrationContext): Json {
  const payload = object(data);
  const field = contract === execution ? "block" : contract === toolExecution ? "input" : null;
  if (!payload || !field) return data;
  const block = object(payload[field]);
  if (block?.kind !== "toolcall" || block.name !== "context_recall") return data;
  const outcome = object(field === "block" ? block.outcome : payload.output);
  const implementation = object(outcome?.implementation) ?? object(object(block.invocation)?.implementation);
  if (implementation?.id !== recall) return data;

  // Only a valid v9 call names a source. Invalid arguments (including extra fields)
  // are the recorded reason for a rejection, not an older spelling of a valid call.
  const input = object(block.input);
  if (input?.kind !== "structured") return data;
  const args = v9Arguments.safeParse(input.value);
  if (!args.success) return data;
  const position = locate(args.data.ref, context);
  if (!position) {
    if (outcome?.kind === "succeeded") throw new Error("Cannot locate the recorded source of a recalled attachment.");
    return data;
  }
  const call = { ...block, input: { kind: "structured", value: position } };
  if (outcome?.kind !== "succeeded") return { ...payload, [field]: call };

  // V9 returned the selected ref and file, with a generated marker in the first model slot.
  const result = v9Result.parse(outcome.data);
  if (result.ref !== args.data.ref || !Array.isArray(outcome.model))
    throw new Error("Invalid v9 attachment recall result.");
  const model = [...outcome.model];
  const marker = object(model[0]);
  if (marker?.kind === "text" && marker.text === `<recalled-attachment ref="${result.ref}"/>`)
    model[0] = { kind: "text", text: `<recalled-attachment record="${position.record}" part="${position.part}"/>` };
  const converted = { ...outcome, data: { ...position, attachment: result.attachment }, model };
  return field === "block" ? { ...payload, block: { ...call, outcome: converted } }
    : { ...payload, input: call, output: converted };
}

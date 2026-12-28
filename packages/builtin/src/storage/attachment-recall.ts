import type { Json } from "@asterism-app/sdk/contracts";
import type { RecordMigrationContext } from "@asterism-app/sdk/runtime";

function object(value: Json | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

const execution = "asterism.builtin/agent.execution";
const toolExecution = "asterism.builtin/agent.tool-execution";

/** V9 counted the opening sender envelope and each captured file's address as separate model parts. */
function locate(ref: Json | undefined, context: RecordMigrationContext) {
  const match = typeof ref === "string" && /^A([1-9]\d*)\.([1-9]\d*)$/.exec(ref);
  if (!match) return null;
  const record = Number(match[1]), projected = Number(match[2]);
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
  const field = contract === execution ? "block" : "input";
  const block = object(payload?.[field]);
  if (!payload || block?.kind !== "toolcall" || block.name !== "context_recall") return data;
  const input = object(block.input);
  const args = input?.kind === "structured" && object(input.value);
  const outcome = object(contract === execution ? block.outcome : payload.output);
  const result = object(outcome?.data);
  const recalled = result && object(result.attachment);
  const position = locate(recalled ? result.ref : args ? args.ref : undefined, context);
  // Rejected calls may name arbitrary nonexistent positions. Their original arguments are historical facts.
  if (!position) {
    if (recalled) throw new Error("Cannot locate the recorded source of a recalled attachment.");
    return data;
  }
  const call = { ...block, input: { ...input, value: position } };
  if (!outcome || !recalled || !Array.isArray(outcome.model)) return { ...payload, [field]: call };
  const model = outcome.model.map((value, index) => {
    const part = object(value);
    if (index !== 0 || part?.kind !== "text" || part.text !== `<recalled-attachment ref="${result.ref}"/>`) return value;
    return { ...part, text: `<recalled-attachment record="${position.record}" part="${position.part}"/>` };
  });
  const converted = { ...outcome, data: { ...position, attachment: recalled }, model };
  return contract === execution ? { ...payload, block: { ...call, outcome: converted } }
    : { ...payload, input: call, output: converted };
}

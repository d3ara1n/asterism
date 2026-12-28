import { migrateAttachmentRecall } from "./attachment-recall.ts";
import { migrateExecutionMeasurements } from "./request-measurements.ts";
import type { Json } from "@asterism-app/sdk/contracts";
import type { PluginRecordMigration, PluginStorageDeclaration, RecordMigrationEntry } from "@asterism-app/sdk/runtime";
import { migrateAskUser } from "./ask-user.ts";
import { migrateSubagentOutcome } from "./subagent-activity.ts";

// Persisted identities and payload fields for this step are fixed independently of runtime contracts.
const execution = "asterism.builtin/agent.execution";
const toolExecution = "asterism.builtin/agent.tool-execution";

function migrateV1ToV2(contract: string, data: Json): Json {
  const field = contract === execution ? "block" : contract === toolExecution ? "input" : null;
  if (!field || !data || typeof data !== "object" || Array.isArray(data)) return data;
  const block = data[field];
  if (!block || typeof block !== "object" || Array.isArray(block) || block.kind !== "toolcall"
    || !Object.hasOwn(block, "arguments") || !Object.hasOwn(block, "argumentsText")
    || Object.hasOwn(block, "input") || Object.hasOwn(block, "draft")) return data;
  const { arguments: value, argumentsText: text, ...rest } = block;
  if (text !== null && typeof text !== "string") return data;
  return { ...data, [field]: { ...rest,
    // Draft text (even empty) distinguishes unfinished input from a fully parsed JSON null.
    input: text !== null && value === null ? null : { kind: "structured", value },
    draft: text === null ? null : { kind: "structured", text },
  } };
}

function object(value: Json | undefined): { [key: string]: Json } | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}
function v2Block({ contract, data }: RecordMigrationEntry) {
  const field = contract === execution ? "block" : contract === toolExecution ? "input" : null;
  const payload = object(data);
  const block = field ? object(payload?.[field]) : undefined;
  if (!field || !payload || !block || typeof block.responseId !== "string" || typeof block.ordinal !== "number"
    || (block.kind !== "text" && block.kind !== "thinking" && block.kind !== "toolcall")) return null;
  return { field, payload, block, responseId: block.responseId, ordinal: block.ordinal };
}

/** Version 2 has no explicit exclusions. Derive them from each original response, not the currently selected path. */
const migrateV2ToV3 = {
  groupBy: record => v2Block(record)?.responseId ?? null,
  migrate(records) {
    const blocks = records.map(v2Block);
    let lastBody = -1;
    const generated = blocks.map(entry => {
      if (!entry) return false;
      const { block, ordinal } = entry;
      const usable = typeof block.phantom === "boolean" ? !block.phantom
        : block.kind === "toolcall" ? object(block.input) !== undefined && block.draft === null : block.complete === true;
      if (usable && block.kind !== "thinking") lastBody = Math.max(lastBody, ordinal);
      return usable;
    });
    return blocks.map((entry, index) => {
      if (!entry || typeof entry.block.phantom === "boolean") return records[index]!.data;
      const { block, field, ordinal, payload } = entry;
      return { ...payload, [field]: { ...block, phantom: !generated[index] || ordinal > lastBody } };
    });
  },
} satisfies PluginRecordMigration;

const exposeImplementation = "asterism.builtin/resource.expose";
const linkImplementation = "asterism.builtin/resource.link";

function convertExposePayload(value: Json | undefined): { receiver_id: string; resource_id: "self"; linked: boolean } | null {
  const payload = object(value);
  if (!payload || typeof payload.resource_id !== "string" || typeof payload.exposed !== "boolean"
    || Object.hasOwn(payload, "receiver_id") || Object.hasOwn(payload, "linked")) return null;
  return { receiver_id: payload.resource_id, resource_id: "self", linked: payload.exposed };
}

function convertImplementation(value: Json | undefined): { [key: string]: Json } | null {
  const impl = object(value);
  return impl?.id === exposeImplementation ? { ...impl, id: linkImplementation } : null;
}

function convertScriptCalls(calls: Json | undefined): Json[] | null {
  if (!Array.isArray(calls)) return null;
  let changed = false;
  const next = calls.map(entry => {
    const item = object(entry);
    if (!item) return entry;
    const nextImpl = convertImplementation(item.implementation);
    const rename = item.name === "resource_expose";
    if (!nextImpl && !rename) return entry;
    changed = true;
    return { ...item, ...(rename ? { name: "resource_link" } : {}), ...(nextImpl ? { implementation: nextImpl } : {}) };
  });
  return changed ? next : null;
}

function convertOutcome(value: Json | undefined): { [key: string]: Json } | null {
  const outcome = object(value);
  if (!outcome) return null;
  const nextImpl = convertImplementation(outcome.implementation);
  if (nextImpl) {
    const nextData = convertExposePayload(outcome.data);
    let nextModel = outcome.model;
    if (nextData && Array.isArray(outcome.model) && outcome.model.length === 1) {
      const part = object(outcome.model[0]);
      if (part?.kind === "text" && part.text === JSON.stringify(outcome.data)) {
        nextModel = [{ ...part, text: JSON.stringify(nextData) }];
      }
    }
    return { ...outcome, implementation: nextImpl, ...(nextData ? { data: nextData, model: nextModel } : {}) };
  }
  const data = object(outcome.data);
  const nextCalls = convertScriptCalls(data?.calls);
  if (!nextCalls || !data) return null;
  return { ...outcome, data: { ...data, calls: nextCalls } };
}

function convertToolCallBlock(value: Json | undefined): { [key: string]: Json } | null {
  const block = object(value);
  if (!block || block.kind !== "toolcall") return null;
  const invocation = object(block.invocation);
  const nextInvocationImpl = convertImplementation(invocation?.implementation);
  const nextOutcome = convertOutcome(block.outcome);
  const isExpose = block.name === "resource_expose" || nextInvocationImpl !== null;
  const input = object(block.input);
  const nextInputValue = isExpose && input?.kind === "structured" ? convertExposePayload(input.value) : null;
  if (!isExpose && !nextOutcome) return null;
  return {
    ...block,
    ...(block.name === "resource_expose" ? { name: "resource_link" } : {}),
    ...(nextInvocationImpl && invocation ? { invocation: { ...invocation, implementation: nextInvocationImpl } } : {}),
    ...(nextInputValue && input ? { input: { ...input, value: nextInputValue } } : {}),
    ...(nextOutcome ? { outcome: nextOutcome } : {}),
  };
}

/** Version 3 saved self-exposure calls as resource_expose; version 4 represents them uniformly as resource_link with resource_id "self". */
function migrateV3ToV4(contract: string, data: Json): Json {
  const payload = object(data);
  if (!payload) return data;
  if (contract === execution) {
    const nextBlock = convertToolCallBlock(payload.block);
    return nextBlock ? { ...payload, block: nextBlock } : data;
  }
  if (contract === toolExecution) {
    const nextInput = convertToolCallBlock(payload.input);
    const nextOutput = convertOutcome(payload.output);
    return nextInput || nextOutput
      ? { ...payload, ...(nextInput ? { input: nextInput } : {}), ...(nextOutput ? { output: nextOutput } : {}) }
      : data;
  }
  return data;
}

/** Empty endpoints represent no links reported. Preserve the original model text, not a reconstructed topology. */
function migrateV4ToV5(contract: string, data: Json): Json {
  const payload = object(data);
  if (!payload) return data;
  const block = object(contract === execution ? payload.block : contract === toolExecution ? payload.input : undefined);
  if (block?.kind !== "toolcall" || block.name !== "resource_inspect") return data;

  function convert(value: Json | undefined) {
    const outcome = object(value);
    if (outcome?.kind !== "succeeded") return null;
    const result = object(outcome.data);
    if (!result) return null;
    const needsLinks = Object.hasOwn(result, "state") && !Object.hasOwn(result, "links");
    let changed = needsLinks;
    const tools = Array.isArray(result.tools) ? result.tools.map(item => {
      const tool = object(item);
      if (!tool || Object.hasOwn(tool, "kind")) return item;
      // All tools were structured before freeform input introduced the kind tag.
      changed = true;
      return { ...tool, kind: "structured" };
    }) : undefined;
    if (!changed) return null;
    return { ...outcome, data: { ...result, ...(needsLinks ? { links: { incoming: [], outgoing: [] } } : {}),
      ...(tools ? { tools } : {}) } };
  }

  const outcome = convert(block.outcome);
  const output = contract === toolExecution ? convert(payload.output) : null;
  if (!outcome && !output) return data;
  return { ...payload, ...(outcome ? { [contract === execution ? "block" : "input"]: { ...block, outcome } } : {}),
    ...(output ? { output } : {}) };
}

/** Execution facts cannot be reconstructed from a provider stop reason, a later branch or the current catalog. */
function migrateCompletion(completion: Record<string, Json>) {
  const next: Record<string, Json> = { termination: { reason: "unknown" }, ...completion };
  if (Array.isArray(completion.extensions)) next.extensions = completion.extensions.map(entry => {
    const extension = object(entry);
    if (!extension || object(extension.contract)?.id !== "asterism.builtin/agent.request-context") return entry;
    const measurements = object(extension.data);
    if (!measurements || Object.hasOwn(measurements, "checkpointId")) return entry;
    return { ...extension, data: { ...measurements, checkpointId: { unknown: true } } };
  });
  return next;
}

function migrateV5ToV6(contract: string, data: Json): Json {
  const field = contract === execution ? "block" : contract === toolExecution ? "input" : null;
  const payload = object(data);
  const block = field && payload ? object(payload[field]) : undefined;
  if (!field || !payload || !block) return data;
  const completion = object(block.completion);
  const outcome = block.kind === "toolcall" ? migrateSubagentOutcome(block.outcome) : null;
  const output = contract === toolExecution ? migrateSubagentOutcome(payload.output) : null;
  if (!completion && !outcome && !output) return data;
  return { ...payload, [field]: { ...block, ...(completion ? { completion: migrateCompletion(completion) } : {}),
    ...(outcome ? { outcome } : {}) }, ...(output ? { output } : {}) };
}

/** Only Agents could receive Board notifications in v7. The rendered model text is already accurate. */
function tagBoardRecipients(value: Json | undefined) {
  const outcome = object(value);
  const result = object(outcome?.data);
  if (!outcome || !result || !Array.isArray(result.notified) || !result.notified.length) return null;
  switch (object(outcome.implementation)?.id) {
    case "asterism.builtin/board.plan":
    case "asterism.builtin/board.update":
    case "asterism.builtin/board.delete":
      return { ...outcome, data: { ...result, notified: result.notified.map(value => {
        const entry = object(value);
        return entry ? { kind: "agent", ...entry } : value;
      }) } };
    default: return null;
  }
}

function migrateV7ToV8(contract: string, data: Json): Json {
  const next = migrateAskUser(contract, data);
  const payload = object(next);
  if (!payload) return next;
  if (contract === execution) {
    const block = object(payload.block);
    const outcome = block?.kind === "toolcall" && tagBoardRecipients(block.outcome);
    if (outcome) return { ...payload, block: { ...block, outcome } };
  } else if (contract === toolExecution) {
    const output = tagBoardRecipients(payload.output);
    if (output) return { ...payload, output };
  }
  return next;
}

/** A recorded catalog has a size but no entry count. Zero is the migration default.
 * Tool names are independent of declaration size, which was not measured. */
function migrateV8ToV9(contract: string, data: Json): Json {
  const field = contract === execution ? "block" : "input";
  const payload = object(data);
  const block = object(payload?.[field]);
  const completion = object(block?.completion);
  if (!payload || !block || !completion || !Array.isArray(completion.extensions)) return data;
  const index = completion.extensions.findIndex(entry =>
    object(object(entry)?.contract)?.id === "asterism.builtin/agent.request-context");
  const extension = object(completion.extensions[index]);
  const measurements = object(extension?.data);
  if (!extension || !Array.isArray(measurements?.system)) return data;
  const catalogIndex = measurements.system.findIndex(value => {
    const item = object(value);
    return item?.kind === "system" && item.from === "asterism.builtin/skills";
  });
  if (catalogIndex === -1) return data;
  const system = [...measurements.system];
  system[catalogIndex] = { ...object(system[catalogIndex]), kind: "skills", count: 0 };
  const extensions = [...completion.extensions];
  extensions[index] = { ...extension, data: { ...measurements, system } };
  return { ...payload, [field]: { ...block, completion: { ...completion, extensions } } };
}

export const agentToolHistoryStorage = {
  kind: "records", id: "agent-tool-history", contracts: [execution, toolExecution], version: 10,
  migrations: {
    1: migrateV1ToV2, 2: migrateV2ToV3, 3: migrateV3ToV4, 4: migrateV4ToV5, 5: migrateV5ToV6,
    6: migrateExecutionMeasurements, 7: migrateV7ToV8, 8: migrateV8ToV9, 9: migrateAttachmentRecall,
  },
} satisfies PluginStorageDeclaration;

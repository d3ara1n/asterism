import type { Json } from "@asterism-app/sdk/contracts";

function object(value: Json | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

/** Earlier measurements were all HTTP. A missing measurement stays missing. */
function migrateRequestTransport(data: Json): Json {
  const record = object(data);
  const completion = object(record?.completion);
  const timing = object(completion?.timing);
  if (!record || !completion || !timing) return data;
  return { ...record, completion: { ...completion, timing: { ...timing, transport: "http" } } };
}

/** Historical message parts do not say which files survived projection for an Agent request. */
export function migrateAgentMeasurements(_contract: string, data: Json): Json {
  const record = object(migrateRequestTransport(data));
  const completion = object(record?.completion);
  if (!record || !completion) return data;
  const extensions = Array.isArray(completion.extensions) ? completion.extensions : [];
  const unknown = { contract: { id: "asterism.builtin/agent.input-has-files" }, data: null };
  return { ...record, completion: { ...completion, extensions: [...extensions, unknown] } };
}

function peek(value: Json | undefined) {
  const outcome = object(value);
  const id = object(outcome?.implementation)?.id;
  const data = object(outcome?.data);
  if (!outcome || (id !== "asterism.builtin/agent.peek" && id !== "asterism.builtin/mesh.peek") || !Array.isArray(data?.requests)) return null;
  return { ...outcome, data: { ...data, requests: data.requests.map(migrateRequestTransport) } };
}

export function migrateExecutionMeasurements(contract: string, data: Json): Json {
  const field = contract === "asterism.builtin/agent.execution" ? "block" : "input";
  const record = object(data);
  const block = object(record?.[field]);
  if (!record || !block) return data;
  const outcome = peek(block.outcome);
  const output = peek(record.output);
  const next = migrateAgentMeasurements(contract, block);
  if (next === block && !outcome && !output) return data;
  return { ...record, [field]: outcome ? { ...object(next), outcome } : next, ...(output && { output }) };
}

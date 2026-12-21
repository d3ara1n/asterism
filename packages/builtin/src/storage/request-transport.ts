import type { Json } from "@asterism-app/sdk/contracts";

function object(value: Json | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

/** Earlier measurements were all HTTP. A missing measurement stays missing. */
export function migrateRequestTransport(_contract: string, data: Json): Json {
  const record = object(data);
  const completion = object(record?.completion);
  const timing = object(completion?.timing);
  if (!record || !completion || !timing) return data;
  return { ...record, completion: { ...completion, timing: { ...timing, transport: "http" } } };
}

function peek(value: Json | undefined) {
  const outcome = object(value);
  const id = object(outcome?.implementation)?.id;
  const data = object(outcome?.data);
  if (!outcome || (id !== "asterism.builtin/agent.peek" && id !== "asterism.builtin/mesh.peek") || !Array.isArray(data?.requests)) return null;
  return { ...outcome, data: { ...data, requests: data.requests.map(request => migrateRequestTransport(id, request)) } };
}

export function migrateExecutionTransport(contract: string, data: Json): Json {
  const field = contract === "asterism.builtin/agent.execution" ? "block" : "input";
  const record = object(data);
  const block = object(record?.[field]);
  if (!record || !block) return data;
  const outcome = peek(block.outcome);
  const output = peek(record.output);
  const next = migrateRequestTransport(contract, block);
  if (next === block && !outcome && !output) return data;
  return { ...record, [field]: outcome ? { ...object(next), outcome } : next, ...(output && { output }) };
}

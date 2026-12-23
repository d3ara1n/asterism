import type { RecordInfo, SessionRecord } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, displayInputParts, Execution, inputSummary, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { RunEnded } from "./contract.ts";

export interface RunIndex {
  id: string;
  input: RecordInfo;
  lastBlock?: string;
  end?: string;
  /** Tool operation records in append order. */
  tools: string[];
}

/** A run starts with one grouped input. Positions of other runs may interleave arbitrarily. */
export function indexRuns(records: readonly RecordInfo[]) {
  const runs = new Map<string, RunIndex>();
  for (const record of records) {
    const id = record.group;
    if (id === undefined) continue;
    if (record.contract.id === AgentInputMessage.id) {
      runs.set(id, { id, input: record, tools: [] });
      continue;
    }
    const run = runs.get(id);
    if (!run) continue;
    if (record.contract.id === RunEnded.id) run.end = record.id;
    if (record.contract.id === Execution.id) run.lastBlock = record.id;
    if (record.contract.id === ToolExecution.id) run.tools.push(record.id);
  }
  return runs;
}

/** One tool call by its model-facing name and implementation contract. */
export interface ToolUse { name: string; implementation: string | null }
/** Response position shared by a live tool block and its operation record. */
export const blockKey = (block: { responseId: string; ordinal: number }) => `${block.responseId}:${block.ordinal}`;

export function runSummary(records: readonly SessionRecord[]) {
  const input = AgentInputMessage.decodeAll(records)[0];
  const end = RunEnded.decodeAll(records)[0];
  const last = Execution.decodeAll(records)[0];
  const block = last?.status === "known" ? last.data.block : null;
  const result = end?.status === "known" ? end.data : null;
  const summary = result?.reason === "completed" && block?.kind === "text" && !block.phantom ? block.text : null;
  const tools = ToolExecution.decodeAll(records).flatMap((entry): (ToolUse & { block: string })[] => {
    if (entry.status !== "known") return [];
    const { input, output } = entry.data;
    return [{ name: input.name, implementation: output?.implementation?.id ?? input.invocation?.implementation?.id ?? null, block: blockKey(input) }];
  });
  const message = input?.status === "known" ? input.data : null;
  return {
    sender: message?.sender ?? null,
    source: message && message.sender.kind !== "user" ? message.sender.name : null,
    input: message ? inputSummary(displayInputParts(message)) : "",
    text: summary || result?.error || (message ? inputSummary(displayInputParts(message)) : ""),
    result, tools,
  };
}

/**
 * Distinct tools, most recently used first. Calling a tool again moves it to the front, so a fixed number of visible
 * tools behaves as a queue; hidden counts the remaining distinct tools, not calls.
 */
export function recentTools<T extends ToolUse>(calls: readonly T[], visible: number) {
  const latest = new Map<string, T>();
  for (const call of calls) {
    const key = JSON.stringify([call.name, call.implementation]);
    latest.delete(key);
    latest.set(key, call);
  }
  const ordered = Array.from(latest, ([key, call]) => ({ key, call })).reverse();
  return { shown: ordered.slice(0, visible), hidden: Math.max(0, ordered.length - visible), all: ordered };
}

/** Local calendar days between two instants; positive when at is earlier. Daylight-saving shifts do not change the count. */
export function daysBefore(at: number, now: number): number {
  const day = (value: number) => { const date = new Date(value); return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()); };
  return Math.round((day(now) - day(at)) / 86_400_000);
}

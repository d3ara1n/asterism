import type { RecordInfo, SessionRecord } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, displayInputParts, Execution, inputSummary, ToolExecution } from "@asterism-app/builtin-api/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { retainsTimeline } from "../shared/history-observation.ts";
import { RunEnded } from "./contract.ts";
import type { InlineFeedback } from "../agent/feedback.ts";
import { isFinalReply } from "../agent/response-messages.ts";

export interface RunIndex {
  id: string;
  input: RecordInfo;
  end?: RecordInfo;
  /** Tool operation records in append order. */
  tools: RecordInfo[];
  /** Only executions after the last tool operation can belong to the final reply. */
  tail: RecordInfo[];
}

const runContracts = [AgentInputMessage.id, Execution.id, ToolExecution.id, RunEnded.id];

export interface RunObservation {
  snapshot: RendererSessionSnapshot;
  source: string;
  selected: string | null;
  last: string | undefined;
  pending: string[];
  runs: ReadonlyMap<string, RunIndex>;
}

/** A matching tip fixes the ancestry of all runs in this selection. Only operations
 * pending at the previous observation can have changed inside that prefix. */
export function observeRuns(previous: RunObservation | null, snapshot: RendererSessionSnapshot | null,
  source: string, selected: string | null): RunObservation | null {
  if (!snapshot) return null;
  const query = { scope: "timeline" as const, source, contracts: runContracts, group: selected ?? undefined };
  if (previous && previous.source === source && previous.selected === selected) {
    if (previous.snapshot === snapshot) return previous;
    if (retainsTimeline(previous.snapshot, snapshot)
      && snapshot.records.index({ ...query, edge: "last" })[0]?.id === previous.last
      && (!previous.pending.length || snapshot.records.index({ ...query, ids: previous.pending }).every(record => record.pending))) {
      return previous;
    }
  }
  const records = snapshot.records.index(query);
  return { snapshot, source, selected, last: records.at(-1)?.id, runs: indexRuns(records),
    pending: records.filter(record => record.pending).map(record => record.id) };
}

/** A run starts with one grouped input. Positions of other runs may interleave arbitrarily. */
export function indexRuns(records: readonly RecordInfo[]) {
  const runs = new Map<string, RunIndex>();
  for (const record of records) {
    const id = record.group;
    if (id === undefined) continue;
    if (record.contract.id === AgentInputMessage.id) {
      runs.set(id, { id, input: record, tools: [], tail: [] });
      continue;
    }
    const run = runs.get(id);
    if (!run) continue;
    if (record.contract.id === RunEnded.id) run.end = record;
    if (record.contract.id === Execution.id) run.tail.push(record);
    if (record.contract.id === ToolExecution.id) {
      run.tools.push(record);
      run.tail.length = 0;
    }
  }
  return runs;
}

/** Live rows show activity instead of a body preview. Tool completions change the same record in place. */
export function summarySelection(run: RunIndex) {
  const records = [run.input, ...run.tools, ...(run.end ? [...run.tail, run.end] : [])];
  const ids = records.map(record => record.id);
  return { ids, key: JSON.stringify([run.input.sessionId, ids, run.tools.map(tool => tool.pending)]) };
}

/** One tool call by its model-facing name and implementation contract. */
export interface ToolUse { name: string; implementation: string | null }
/** Response position shared by a live tool block and its operation record. */
export const blockKey = (block: { responseId: string; ordinal: number }) => `${block.responseId}:${block.ordinal}`;

/** Retries can leave several responses after the last tool. A blank final response has no account. */
function finalAccount(records: readonly SessionRecord[]) {
  const executions = Execution.decodeAll(records);
  const last = executions.at(-1);
  if (last?.status !== "known") return null;
  const { responseId } = last.data.block;
  const blocks = executions.flatMap(entry =>
    entry.status === "known" && entry.data.block.responseId === responseId ? [entry.data.block] : []);
  if (!isFinalReply(blocks)) return null;
  const lastText = blocks.sort((a, b) => a.ordinal - b.ordinal)
    .findLast(block => block.kind === "text" && !block.phantom && block.text.trim());
  return lastText?.kind === "text" ? lastText.text : null;
}

export function runSummary(records: readonly SessionRecord[]) {
  const input = AgentInputMessage.decodeAll(records)[0];
  const end = RunEnded.decodeAll(records)[0];
  const result = end?.status === "known" ? end.data : null;
  const summary = result?.reason === "completed" ? finalAccount(records) : null;
  // A failure before the first block leaves only the run end. A failed response
  // can already carry the same explanation, with its full diagnostics.
  const feedback: InlineFeedback[] = [];
  if (end && result?.reason === "failed" && result.error) {
    const last = Execution.decodeAll(records).at(-1);
    const termination = last?.status === "known" ? last.data.block.completion?.termination : undefined;
    if (termination?.reason !== "failed" || (termination.message !== result.error && termination.details?.message !== result.error)) {
      feedback.push({ id: `run-error:${end.record.id}`, afterNodeId: end.record.id, level: "error", code: "run_failed", message: result.error });
    }
  }
  const tools = ToolExecution.decodeAll(records).flatMap((entry): (ToolUse & { block: string })[] => {
    if (entry.status !== "known") return [];
    const { input, output } = entry.data;
    return [{ name: input.name, implementation: output?.implementation?.id ?? input.invocation?.implementation?.id ?? null, block: blockKey(input) }];
  });
  const message = input?.status === "known" ? input.data : null;
  const prompt = message ? inputSummary(displayInputParts(message)) : "";
  return {
    sender: message?.sender ?? null,
    source: message && message.sender.kind !== "user" ? message.sender.name : null,
    input: prompt,
    text: summary || result?.error || prompt,
    result, tools, feedback,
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

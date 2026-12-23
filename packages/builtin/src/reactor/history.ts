import type { RecordInfo, SessionRecord } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, displayInputParts, Execution, inputSummary, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { RunEnded } from "./contract.ts";

export interface RunIndex {
  id: string;
  input: RecordInfo;
  lastBlock?: string;
  end?: string;
  calls: number;
  icons: string[];
}

/** A run starts with one grouped input. Positions of other runs may interleave arbitrarily. */
export function indexRuns(records: readonly RecordInfo[]) {
  const runs = new Map<string, RunIndex>();
  for (const record of records) {
    const id = record.group;
    if (id === undefined) continue;
    if (record.contract.id === AgentInputMessage.id) {
      runs.set(id, { id, input: record, calls: 0, icons: [] });
      continue;
    }
    const run = runs.get(id);
    if (!run) continue;
    if (record.contract.id === RunEnded.id) run.end = record.id;
    if (record.contract.id === Execution.id) run.lastBlock = record.id;
    if (record.contract.id === ToolExecution.id) {
      run.calls++;
      if (run.icons.length < 4) run.icons.push(record.id);
    }
  }
  return runs;
}

export function runSummary(records: readonly SessionRecord[]) {
  const input = AgentInputMessage.decodeAll(records)[0];
  const end = RunEnded.decodeAll(records)[0];
  const last = Execution.decodeAll(records)[0];
  const block = last?.status === "known" ? last.data.block : null;
  const result = end?.status === "known" ? end.data : null;
  const summary = result?.reason === "completed" && block?.kind === "text" && !block.phantom ? block.text : null;
  const tools = ToolExecution.decodeAll(records).flatMap(entry => {
    if (entry.status !== "known") return [];
    const { input, output } = entry.data;
    return [{ name: input.name, implementation: output?.implementation?.id ?? input.invocation?.implementation?.id ?? null }];
  });
  const message = input?.status === "known" ? input.data : null;
  return {
    source: message && message.sender.kind !== "user" ? message.sender.name : null,
    text: summary || result?.error || (message ? inputSummary(displayInputParts(message)) : ""),
    result, tools,
  };
}

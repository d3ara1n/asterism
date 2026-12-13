import { completionData, type ModelBlock, type ModelCompletion, type SessionRecord, type SessionView } from "@asterism-app/sdk/contracts";
import { decodeExecution, ContextSummary, ContextShake, AgentRequestContext, AgentInputMessage, type AgentRequestContextData, type AgentMessageSender, type AgentInputPart } from "@asterism-app/builtin-api/contracts";

export type DiagnosticScope = "timeline" | "session";
export interface DiagnosticRequest {
  id: string; kind: "response" | "compression" | "shake"; responseId: string | null;
  model: string; modelScope: string | null; createdAt: string; sequence: number;
  requestParentId: string | null; completion: ModelCompletion | null;
  blocks: { record: SessionRecord; block: ModelBlock }[];
  summary: string | null;
  reasons: Record<string, string> | null;
  onTimeline: boolean;
  relatedInput: { id: string; createdAt: string; startsTurn: boolean; parts: readonly AgentInputPart[]; sender: AgentMessageSender } | null;
  /** Determines only whether the historical projection contains files; multimodal token totals are not presented as a text breakdown. */
  inputHasFiles: boolean | null;
  /** Pre-maintenance estimate saved by a shake or compaction request; null for work requests. */
  tokensBefore: number | null;
  /** Domain extension in this request's completion; null when absent. */
  sent: AgentRequestContextData | null;
}

/** A checkpoint or nonempty shake changes the active projection; an empty review leaves it unchanged. */
export function changesContext(request: Pick<DiagnosticRequest, "kind" | "reasons">): boolean {
  return request.kind === "compression" || (request.kind === "shake" && Object.keys(request.reasons ?? {}).length > 0);
}
interface HistoryState { lastFile: number | null; input: DiagnosticRequest["relatedInput"] }
export interface DiagnosticHistory { requests: DiagnosticRequest[]; unreadable: number }

/** Groups actual output blocks by response; temporary execution feedback does not contribute to historical statistics. */
export function diagnosticHistory(snapshot: Pick<SessionView, "records">, agentId: string, scope: DiagnosticScope): DiagnosticHistory {
  const records = snapshot.records.all({ scope });
  return diagnosticRecords(records, new Set(snapshot.records.index({ scope: "timeline" }).map(record => record.id)), agentId);
}
export function diagnosticRecords(records: readonly SessionRecord[], timelineIds: ReadonlySet<string>, agentId: string): DiagnosticHistory {
  const byId = new Map(records.map(record => [record.id, record]));
  const history = new Map<string, HistoryState>();
  const requests = new Map<string, DiagnosticRequest>();
  let unreadable = 0;
  const stateAt = (id: string | null): HistoryState => id === null ? { lastFile: -1, input: null } : history.get(id) ?? { lastFile: null, input: null };
  const response = (record: SessionRecord, id: string, model: string, parentId: string | null, modelScope: string | null): DiagnosticRequest => {
    const key = `response:${id}`;
    const existing = requests.get(key);
    if (existing) { existing.onTimeline ||= timelineIds.has(record.id); return existing; }
    const state = stateAt(parentId);
    const request: DiagnosticRequest = {
      id: key, kind: "response", responseId: id, model, modelScope, requestParentId: parentId,
      createdAt: record.createdAt, sequence: record.sequence, completion: null, blocks: [], summary: null, reasons: null, tokensBefore: null, sent: null,
      onTimeline: timelineIds.has(record.id), relatedInput: state.input, inputHasFiles: state.lastFile === null ? null : state.lastFile >= 0,
    };
    requests.set(key, request);
    return request;
  };
  for (const record of records) {
    let state = stateAt(record.parentId);
    if (record.source?.resource?.id !== agentId) { history.set(record.id, state); continue; }
    const input = AgentInputMessage.decode(record);
    const summary = ContextSummary.decode(record);
    const shake = ContextShake.decode(record);
    const execution = decodeExecution(record);
    if ([input, summary, shake, execution].some(value => value?.status === "unknown")) {
      unreadable++; state = { input: null, lastFile: null };
    }
    if (input?.status === "known") state = {
      input: { id: record.id, createdAt: record.createdAt, startsTurn: input.data.startsTurn, parts: input.data.parts, sender: input.data.sender },
      lastFile: input.data.parts.some(part => part.kind === "file") ? record.sequence : state.lastFile,
    };
    const maintenance = summary ?? shake;
    if (maintenance?.status === "known") {
      const id = `${summary ? "summary" : "shake"}:${record.id}`;
      const { model, completion, tokensBefore } = maintenance.data;
      requests.set(id, {
        id, kind: summary ? "compression" : "shake", responseId: null, model, modelScope: null,
        requestParentId: null, createdAt: record.createdAt, sequence: record.sequence, completion, tokensBefore, sent: null,
        blocks: [],
        summary: summary?.status === "known" ? summary.data.summary : null,
        reasons: shake?.status === "known" ? shake.data.reasons : null,
        onTimeline: timelineIds.has(record.id),
        relatedInput: state.input, inputHasFiles: state.lastFile === null ? null : state.lastFile >= 0,
      });
    }
    if (summary?.status === "known") {
      const kept = byId.get(summary.data.keptFrom);
      if (kept && state.lastFile !== null && state.lastFile < kept.sequence) state = { ...state, lastFile: -1 };
    }
    if (execution?.status === "known") {
      const block = execution.data.block;
      const request = response(record, block.responseId, block.source.model, block.requestParentId, block.source.scope);
      if (!request.blocks.some(item => item.block.ordinal === block.ordinal)) request.blocks.push({ record, block });
      if (block.completion) {
        request.completion = block.completion;
        request.sent = completionData(block.completion, AgentRequestContext);
      }
      if (block.complete && block.kind === "toolcall" && block.outcome?.model.some(part => part.kind === "file"))
        state = { ...state, lastFile: record.sequence };
    }
    history.set(record.id, state);
  }
  for (const request of requests.values()) {
    request.blocks.sort((a, b) => a.block.ordinal - b.block.ordinal);
  }
  return { requests: [...requests.values()].sort((a, b) => b.sequence - a.sequence), unreadable };
}

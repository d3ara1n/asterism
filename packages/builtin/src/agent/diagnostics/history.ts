import { completionData, type ModelBlock, type ModelCompletion, type SessionRecord, type SessionView } from "@asterism-app/sdk/contracts";
import { decodeExecution, ContextCheckpoint, ContextPruning, AgentRequestContext, AgentInputMessage, type AgentRequestContextData, type AgentMessageSender, type AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { MaintenanceSource } from "../model-identity.ts";
import { checkpointDisplay, type CheckpointDisplay } from "../checkpoint-display.ts";

export type DiagnosticScope = "timeline" | "session";
export interface DiagnosticRequest {
  id: string; kind: "response" | "compaction" | "pruning"; responseId: string | null;
  model: string; modelScope: string | null; createdAt: string; sequence: number;
  requestParentId: string | null; completion: ModelCompletion | null;
  blocks: { record: SessionRecord; block: ModelBlock }[];
  checkpoint: CheckpointDisplay | null;
  reasons: Record<string, string> | null;
  onTimeline: boolean;
  relatedInput: { id: string; createdAt: string; startsTurn: boolean; parts: readonly AgentInputPart[]; sender: AgentMessageSender } | null;
  /** Determines only whether the historical projection contains files; multimodal token totals are not presented as a text breakdown. */
  inputHasFiles: boolean | null;
  /** Pre-maintenance estimate saved by a pruning or compaction request; null for work requests. */
  tokensBefore: number | null;
  /** Domain extension in this request's completion; null when absent. */
  sent: AgentRequestContextData | null;
}

/** A checkpoint or nonempty pruning review changes the active projection; an empty review leaves it unchanged. */
export function changesContext(request: Pick<DiagnosticRequest, "kind" | "reasons">): boolean {
  return request.kind === "compaction" || (request.kind === "pruning" && Object.keys(request.reasons ?? {}).length > 0);
}
interface HistoryState { lastFile: number | null; lastCheckpoint: number; input: DiagnosticRequest["relatedInput"] }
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
  const compactedThrough = new Map<string, number>();
  const stateAt = (id: string | null): HistoryState => id === null ? { lastFile: -1, lastCheckpoint: -1, input: null }
    : history.get(id) ?? { lastFile: null, lastCheckpoint: -1, input: null };
  // A later model can reuse an older checkpoint or the full path. Keep the file position until the request's selection is known.
  function hasFiles({ lastFile, lastCheckpoint }: HistoryState, checkpointId?: AgentRequestContextData["checkpointId"]): boolean | null {
    if (lastFile === null) return null;
    if (lastFile < 0) return false;
    if (checkpointId === null || lastFile > lastCheckpoint) return true;
    const boundary = typeof checkpointId === "string" ? compactedThrough.get(checkpointId) : undefined;
    return boundary === undefined ? null : lastFile > boundary;
  }
  const response = (record: SessionRecord, id: string, model: string, parentId: string | null, modelScope: string | null): DiagnosticRequest => {
    const key = `response:${id}`;
    const existing = requests.get(key);
    if (existing) { existing.onTimeline ||= timelineIds.has(record.id); return existing; }
    const state = stateAt(parentId);
    const request: DiagnosticRequest = {
      id: key, kind: "response", responseId: id, model, modelScope, requestParentId: parentId,
      createdAt: record.createdAt, sequence: record.sequence, completion: null, blocks: [], checkpoint: null, reasons: null, tokensBefore: null, sent: null,
      onTimeline: timelineIds.has(record.id), relatedInput: state.input, inputHasFiles: null,
    };
    requests.set(key, request);
    return request;
  };
  for (const record of records) {
    let state = stateAt(record.parentId);
    if (record.source?.resource?.id !== agentId) { history.set(record.id, state); continue; }
    const input = AgentInputMessage.decode(record);
    const checkpoint = ContextCheckpoint.decode(record);
    const pruning = ContextPruning.decode(record);
    const execution = decodeExecution(record);
    if ([input, checkpoint, pruning, execution].some(value => value?.status === "unknown")) {
      unreadable++; state = { ...state, input: null, lastFile: null };
    }
    if (input?.status === "known") state = {
      ...state,
      input: { id: record.id, createdAt: record.createdAt, startsTurn: input.data.startsTurn, parts: input.data.parts, sender: input.data.sender },
      lastFile: input.data.parts.some(part => part.kind === "file") ? record.sequence : state.lastFile,
    };
    const maintenance = checkpoint ?? pruning;
    if (maintenance?.status === "known") {
      const id = `${checkpoint ? "checkpoint" : "pruning"}:${record.id}`;
      const { model, completion, tokensBefore } = maintenance.data;
      requests.set(id, {
        id, kind: checkpoint ? "compaction" : "pruning", responseId: null, model, modelScope: completionData(completion, MaintenanceSource)?.scope ?? null,
        requestParentId: null, createdAt: record.createdAt, sequence: record.sequence, completion, tokensBefore, sent: null,
        blocks: [],
        checkpoint: checkpoint?.status === "known" ? checkpointDisplay(checkpoint.data) : null,
        reasons: pruning?.status === "known" ? pruning.data.reasons : null,
        onTimeline: timelineIds.has(record.id),
        relatedInput: state.input, inputHasFiles: hasFiles(state),
      });
    }
    if (checkpoint?.status === "known") {
      const end = byId.get(checkpoint.data.compactedThrough);
      if (end) compactedThrough.set(record.id, end.sequence);
      state = { ...state, lastCheckpoint: record.sequence };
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
    if (request.kind === "response") request.inputHasFiles = hasFiles(stateAt(request.requestParentId), request.sent?.checkpointId);
    request.blocks.sort((a, b) => a.block.ordinal - b.block.ordinal);
  }
  return { requests: [...requests.values()].sort((a, b) => b.sequence - a.sequence), unreadable };
}

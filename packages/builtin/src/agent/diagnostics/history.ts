import { completionData, type ModelBlock, type ModelCompletion, type SessionRecord, type SessionView } from "@asterism-app/sdk/contracts";
import { decodeExecution, ContextCheckpoint, ContextPruning, AgentRequestContext, AgentInputMessage, type AgentRequestContextData, type AgentMessageSender, type AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { InputHasFiles } from "../request-context.ts";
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
export interface DiagnosticHistory { requests: DiagnosticRequest[]; unreadable: number }

/** Groups actual output blocks by response; temporary execution feedback does not contribute to historical statistics. */
export function diagnosticHistory(snapshot: Pick<SessionView, "records">, agentId: string, scope: DiagnosticScope): DiagnosticHistory {
  const records = snapshot.records.all({ scope });
  return diagnosticRecords(records, new Set(snapshot.records.index({ scope: "timeline" }).map(record => record.id)), agentId);
}
export function diagnosticRecords(records: readonly SessionRecord[], timelineIds: ReadonlySet<string>, agentId: string): DiagnosticHistory {
  const inputs = new Map<string, DiagnosticRequest["relatedInput"]>();
  const requests = new Map<string, DiagnosticRequest>();
  let unreadable = 0;
  const inputAt = (id: string | null) => id === null ? null : inputs.get(id) ?? null;
  const response = (record: SessionRecord, id: string, model: string, parentId: string | null, modelScope: string | null): DiagnosticRequest => {
    const key = `response:${id}`;
    const existing = requests.get(key);
    if (existing) { existing.onTimeline ||= timelineIds.has(record.id); return existing; }
    const request: DiagnosticRequest = {
      id: key, kind: "response", responseId: id, model, modelScope, requestParentId: parentId,
      createdAt: record.createdAt, sequence: record.sequence, completion: null, blocks: [], checkpoint: null, reasons: null, tokensBefore: null, sent: null,
      onTimeline: timelineIds.has(record.id), relatedInput: inputAt(parentId), inputHasFiles: null,
    };
    requests.set(key, request);
    return request;
  };
  for (const record of records) {
    let relatedInput = inputAt(record.parentId);
    if (record.source?.resource?.id !== agentId) { inputs.set(record.id, relatedInput); continue; }
    const input = AgentInputMessage.decode(record);
    const checkpoint = ContextCheckpoint.decode(record);
    const pruning = ContextPruning.decode(record);
    const execution = decodeExecution(record);
    if ([input, checkpoint, pruning, execution].some(value => value?.status === "unknown")) {
      unreadable++; relatedInput = null;
    }
    if (input?.status === "known") relatedInput = {
      id: record.id, createdAt: record.createdAt, startsTurn: input.data.startsTurn, parts: input.data.parts, sender: input.data.sender,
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
        relatedInput, inputHasFiles: completionData(completion, InputHasFiles),
      });
    }
    if (execution?.status === "known") {
      const block = execution.data.block;
      const request = response(record, block.responseId, block.source.model, block.requestParentId, block.source.scope);
      if (!request.blocks.some(item => item.block.ordinal === block.ordinal)) request.blocks.push({ record, block });
      if (block.completion) {
        request.completion = block.completion;
        request.inputHasFiles = completionData(block.completion, InputHasFiles);
        request.sent = completionData(block.completion, AgentRequestContext);
      }
    }
    inputs.set(record.id, relatedInput);
  }
  for (const request of requests.values()) {
    request.blocks.sort((a, b) => a.block.ordinal - b.block.ordinal);
  }
  return { requests: [...requests.values()].sort((a, b) => b.sequence - a.sequence), unreadable };
}

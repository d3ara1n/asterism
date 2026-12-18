import type { SessionRecord, SessionSnapshot, ModelItem, RecordInfo, LanguageModelInfo } from "@asterism-app/sdk/contracts";
import type { z } from "zod";
import { decodeExecution, ContextShake, ContextCheckpoint, AgentInputMessage, type AgentResponseBlock } from "@asterism-app/builtin-api/contracts";
import { projectInputMessage } from "./input-message.ts";
import { applyShake } from "./context-shake.ts";
import { responseMessages } from "./response-messages.ts";
import { readRecords, type RecordRead } from "../shared/record-reading.ts";

/** Projection depends only on pure contracts; background requests and the frontend context panel share the same rules, and the background entry point converts failures to plugin errors. */
export class ContextProjectionError extends Error {}
export type CheckpointSelection = Pick<LanguageModelInfo, "compaction" | "protocol">;

export function reviewedSinceCheckpoint(context: AgentContext, agentId: string) {
  return context.path.some(record => record.source?.resource?.id === agentId && record.contract.id === ContextShake.id
    && (!context.checkpoint || record.sequence > context.checkpoint.record.sequence));
}
export function effectiveShake(record: SessionRecord): boolean {
  const shake = ContextShake.decode(record);
  return shake?.status === "known" && Object.keys(shake.data.reasons).length > 0;
}
/** A response and all its tool results are indivisible; indices address AgentContext.path. */
export interface ContextGroup { items: ModelItem[]; first: number; last: number; resultRecords?: ReadonlyMap<string, SessionRecord>; startRecord?: string | null }
export interface AgentContext {
  path: readonly SessionRecord[];
  groups: ContextGroup[];
  checkpoint: { record: SessionRecord; data: z.infer<typeof ContextCheckpoint.schema> } | null;
}
export function summaryItem(summary: string): ModelItem {
  return { kind: "context", parts: [{ kind: "text", text: `The following summary describes earlier conversation. Recent messages follow it.\n<summary>\n${summary}\n</summary>` }] };
}
export function contextMessages(context: AgentContext): ModelItem[] {
  const content = context.checkpoint?.data.content;
  return [...(content?.kind === "summary" ? [summaryItem(content.text)] : []), ...context.groups.flatMap(group => group.items)];
}
export function nativeCheckpoint(context: AgentContext) {
  const content = context.checkpoint?.data.content;
  return content?.kind === "native" ? content : undefined;
}
export function projectAgentContext(snapshot: Pick<SessionSnapshot, "records">, agentId: string, selection?: CheckpointSelection): AgentContext {
  return readRecords(agentContextRead(snapshot.records.index({ scope: "timeline" }), agentId, selection), snapshot.records.all);
}

/** The reading window follows the latest occurrence. Model input follows the latest applicable checkpoint. */
export function* agentCheckpointRead(index: readonly RecordInfo[], agentId: string, selection?: CheckpointSelection): RecordRead<AgentContext["checkpoint"]> {
  let before: string | undefined;
  for (;;) {
    const [record] = yield { scope: "timeline", contracts: [ContextCheckpoint.id], source: agentId, edge: "last", before, limit: 1 };
    if (!record) return null;
    const checkpoint = ContextCheckpoint.decode(record);
    if (checkpoint?.status !== "known") throw new ContextProjectionError("The context checkpoint could not be decoded.");
    const { content } = checkpoint.data;
    if (!selection || (content.kind === selection.compaction && (content.kind === "summary" || content.protocol === selection.protocol))) {
      validateContextBoundary(index, checkpoint);
      return checkpoint;
    }
    before = record.id;
  }
}

/** Local requests and remote readers execute the same selection and boundary validation. */
export function* agentContextRead(index: readonly RecordInfo[], agentId: string, selection?: CheckpointSelection): RecordRead<AgentContext> {
  const checkpoint = yield* agentCheckpointRead(index, agentId, selection);
  const path = yield { scope: "timeline", ...(checkpoint ? { from: checkpoint.data.keptFrom } : {}) };
  const preceding = boundaryPrelude(index, path, agentId, checkpoint);
  const prelude = preceding.length ? yield { scope: "timeline", ids: preceding } : [];
  return projectContextRecords([...prelude, ...path], agentId, checkpoint, index);
}

function validateContextBoundary(index: readonly RecordInfo[], checkpoint: AgentContext["checkpoint"]): void {
  if (!checkpoint) return;
  const boundary = index.findIndex(record => record.id === checkpoint.data.keptFrom);
  const end = index.findIndex(record => record.id === checkpoint.record.id);
  if (boundary < 0 || end <= boundary)
    throw new ContextProjectionError("The context checkpoint retained boundary is not a preceding record on this path.");
}

/** A response may start before the retained interval. Read only its intervening positions to validate the cut in projected order. */
function boundaryPrelude(index: readonly RecordInfo[], path: readonly SessionRecord[], agentId: string, checkpoint: AgentContext["checkpoint"]): string[] {
  if (!checkpoint) return [];
  const positions = new Map(index.map((record, position) => [record.id, position]));
  const boundary = positions.get(checkpoint.data.keptFrom)!;
  let start = boundary;
  for (const record of path) {
    if (record.source?.resource?.id !== agentId) continue;
    const execution = decodeExecution(record);
    if (execution?.status !== "known" || execution.data.block.phantom) continue;
    const origin = execution.data.block.requestParentId;
    const position = origin === null ? -1 : positions.get(origin);
    if (position !== undefined) start = Math.min(start, position + 1);
  }
  return index.slice(start, boundary).map(record => record.id);
}

/** Body projection operates on the retained interval; ancestry validation uses the complete metadata path. */
function projectContextRecords(path: readonly SessionRecord[], agentId: string, checkpoint: AgentContext["checkpoint"],
  index: readonly RecordInfo[]): AgentContext {
  const positions = new Map(index.map((record, position) => [record.id, position]));
  const local = new Map(path.map((record, position) => [record.id, position]));
  const responses = new Map<string, { record: SessionRecord; block: AgentResponseBlock }[]>();
  const submitted = new Set<string>();
  const reasons = new Map<string, string>();
  for (const record of path) {
    if (record.source?.resource?.id !== agentId) continue;
    const shake = ContextShake.decode(record);
    if (shake?.status === "unknown") throw new ContextProjectionError("The context shake could not be decoded.");
    if (shake) {
      for (const [id, reason] of Object.entries(shake.data.reasons)) {
        const position = positions.get(id);
        if (position === undefined || position >= positions.get(record.id)!)
          throw new ContextProjectionError("The removed tool call does not precede its context shake.");
        reasons.set(id, reason);
      }
      continue;
    }
    const decoded = decodeExecution(record);
    if (decoded?.status !== "known") continue;
    const block = decoded.data.block;
    if (decoded.data.submitted && block.kind === "toolcall") submitted.add(block.callId);
    const blocks = responses.get(block.responseId) ?? [];
    blocks.push({ record, block }); responses.set(block.responseId, blocks);
  }
  const after = new Map<string | null, { record: SessionRecord; block: AgentResponseBlock }[][]>();
  for (const blocks of responses.values()) {
    const origin = blocks[0]!.block.requestParentId;
    const position = origin === null ? -1 : positions.get(origin);
    if (position === undefined || blocks.some(item => item.block.requestParentId !== origin || position >= positions.get(item.record.id)!))
      throw new ContextProjectionError("Response request origin is not a preceding record on this path.");
    const groups = after.get(origin) ?? [];
    blocks.sort((a, b) => a.block.ordinal - b.block.ordinal);
    groups.push(blocks); after.set(origin, groups);
  }
  const groups: ContextGroup[] = [];
  const emit = (origin: string | null) => {
    for (const blocks of after.get(origin) ?? []) {
      const resultRecords = new Map<string, SessionRecord>();
      const removed = new Map<string, string>();
      for (const { block, record } of blocks) {
        if (block.kind !== "toolcall" || block.phantom || !block.outcome) continue;
        const reason = reasons.get(record.id);
        if (reason) removed.set(block.callId, reason);
        else resultRecords.set(block.callId, record);
      }
      const response = responseMessages(blocks.map(({ block }) => block), submitted);
      const items = removed.size ? applyShake(response, id => removed.get(id)) : response;
      const indices = blocks.map(({ record }) => local.get(record.id)!);
      if (items.length) groups.push({ items, first: Math.min(...indices), last: Math.max(...indices),
        startRecord: origin, resultRecords,
      });
    }
  };
  emit(null);
  for (const origin of after.keys()) if (origin !== null && !local.has(origin)) emit(origin);
  for (const [index, record] of path.entries()) {
    const message = AgentInputMessage.decode(record);
    if (message?.status === "known" && record.source?.resource?.id === agentId)
      groups.push({ first: index, last: index, items: [projectInputMessage(message.data)] });
    const context = record.context;
    if (context && (context.recipient === null || context.recipient === agentId))
      groups.push({ first: index, last: index, items: [{ kind: "context", parts: [{ kind: "text", text: context.text }] }] });
    emit(record.id);
  }
  if (!checkpoint) return { path, checkpoint, groups };
  const boundary = local.get(checkpoint.data.keptFrom)!;
  let retaining = false;
  for (const group of groups) {
    if (group.first >= boundary) retaining = true;
    else if (group.last >= boundary || retaining)
      throw new ContextProjectionError("The context checkpoint boundary splits a response or reorders context.");
  }
  return { path, checkpoint, groups: groups.filter(group => group.first >= boundary) };
}

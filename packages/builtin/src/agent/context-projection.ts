import type { SessionRecord, SessionSnapshot, ModelItem, RecordInfo, LanguageModelInfo } from "@asterism-app/sdk/contracts";
import type { z } from "zod";
import { decodeExecution, ContextPruning, ContextCheckpoint, AgentInputMessage, type AgentTimelineSnapshot, type ExecutionEntry, type TimelineEntry, type TimelinePosition } from "@asterism-app/builtin-api/contracts";
import { TimelineLinks } from "./timeline-links.ts";
import { projectInputMessage } from "./input-message.ts";
import { applyPruning, removedToolCall } from "./context-pruning.ts";
import { responseMessages } from "./response-messages.ts";
import { readRecords, type RecordRead } from "../shared/record-reading.ts";

/** Projection depends only on pure contracts; background requests and the frontend context panel share the same rules, and the background entry point converts failures to plugin errors. */
export class ContextProjectionError extends Error {}
export type CheckpointSelection = Pick<LanguageModelInfo, "compaction" | "protocol">;

export function reviewedSinceCheckpoint(context: AgentTimelineSnapshot) {
  return context.path.some(record => record.kind === "pruning" && (!context.checkpoint || record.sequence > context.checkpoint.record.sequence));
}
export function changedByPruning(record: TimelineEntry) {
  return record.kind === "pruning" && Object.keys(record.data.reasons).length > 0;
}
export function effectivePruning(record: SessionRecord): boolean {
  const pruning = ContextPruning.decode(record);
  return pruning?.status === "known" && Object.keys(pruning.data.reasons).length > 0;
}
/** A response and all its tool results are indivisible; indices address AgentContext.path. */
export interface ContextGroup {
  items: ModelItem[];
  first: number;
  last: number;
  resultRecords?: ReadonlyMap<string, ExecutionEntry>;
  /** Exact generated annotation to original record, for matching after context transforms. */
  removedRecords?: ReadonlyMap<string, ExecutionEntry>;
  startRecord?: string | null;
}
export interface AgentContext extends AgentTimelineSnapshot {
  groups: ContextGroup[];
}
export function summaryItem(summary: string): ModelItem {
  return { kind: "context", parts: [{ kind: "text", text: `The following summary describes earlier conversation.\n<summary>\n${summary}\n</summary>` }] };
}
export function contextMessages(context: AgentContext): ModelItem[] {
  const content = context.checkpoint?.data.content;
  return [...(content?.kind === "summary" ? [summaryItem(content.text)] : []), ...context.groups.flatMap(group => group.items)];
}
export function nativeCheckpoint(context: AgentContext) {
  const content = context.checkpoint?.data.content;
  return content?.kind === "native" ? content : undefined;
}
export function projectAgentContext(snapshot: Pick<SessionSnapshot, "records">, resourceId: string, selection?: CheckpointSelection, group: string | null = null): AgentContext {
  const index = snapshot.records.index(group === null ? { scope: "timeline" } : { scope: "timeline", source: resourceId, group });
  return readRecords(agentContextRead(index, resourceId, selection, group), snapshot.records.all);
}

/** The reading window follows the latest occurrence. Model input follows the latest applicable checkpoint. */
export function acceptsCheckpoint(content: z.infer<typeof ContextCheckpoint.schema>["content"], selection?: CheckpointSelection) {
  return !selection || content.kind === "summary" || (selection.compaction === "native" && content.protocol === selection.protocol);
}
export function* agentCheckpointRead(index: readonly RecordInfo[], resourceId: string, selection?: CheckpointSelection, group: string | null = null): RecordRead<{ checkpoint: AgentContext["checkpoint"]; start: number }> {
  let before: string | undefined;
  for (;;) {
    const [record] = yield { scope: "timeline", contracts: [ContextCheckpoint.id], source: resourceId, group, edge: "last", before, limit: 1 };
    if (!record) return { checkpoint: null, start: 0 };
    const checkpoint = ContextCheckpoint.decode(record);
    if (checkpoint?.status !== "known") throw new ContextProjectionError("The context checkpoint could not be decoded.");
    const { content } = checkpoint.data;
    if (acceptsCheckpoint(content, selection)) {
      return { start: retainedStart(index, checkpoint),
        checkpoint: { record: { id: record.id, sequence: record.sequence }, data: checkpoint.data } };
    }
    before = record.id;
  }
}

/** Local requests and remote readers execute the same selection and boundary validation. */
export function* agentContextRead(index: readonly RecordInfo[], resourceId: string, selection?: CheckpointSelection, group: string | null = null): RecordRead<AgentContext> {
  const { checkpoint, start } = yield* agentCheckpointRead(index, resourceId, selection, group);
  // Ungrouped conversations retain session positions (including other groups' request
  // anchors), but never load those groups' bodies. Runs have their own ordered index.
  const path = yield { scope: "timeline", group, ...(group === null ? {} : { source: resourceId }), from: index[start]?.id };
  const retained = timelineEntries(index.slice(start), path, resourceId);
  const preceding = boundaryPrelude(index, retained, start);
  const prelude = preceding.length ? yield { scope: "timeline", ids: preceding, group } : [];
  const entries = prelude.length ? [...timelineEntries(index.slice(start - preceding.length, start), prelude, resourceId), ...retained] : retained;
  return projectTimeline({ path: entries, checkpoint }, index, preceding.length);
}

function timelineEntries(index: readonly RecordInfo[], bodies: readonly SessionRecord[], resourceId: string): TimelineEntry[] {
  let next = 0;
  return index.map(({ id, sequence }) => bodies[next]?.id === id
    ? sessionEntry(bodies[next++]!, resourceId) : { id, sequence, kind: "position" });
}

function sessionEntry(record: SessionRecord, resourceId: string): TimelineEntry {
  const position = { id: record.id, sequence: record.sequence };
  if (record.source?.resource?.id === resourceId) {
    const links = TimelineLinks.decode(record);
    if (links?.status === "known") return { ...position, kind: "context", text: links.data.text };
    const input = AgentInputMessage.decode(record);
    if (input?.status === "known") return { ...position, kind: "input", data: input.data };
    const execution = decodeExecution(record);
    if (execution?.status === "known") return { ...position, kind: "execution", block: execution.data.block, submitted: !!execution.data.submitted };
    const pruning = ContextPruning.decode(record);
    if (pruning?.status === "unknown") throw new ContextProjectionError("The context pruning record could not be decoded.");
    if (pruning) return { ...position, kind: "pruning", data: pruning.data };
    const checkpoint = ContextCheckpoint.decode(record);
    if (checkpoint?.status === "known") return { ...position, kind: "checkpoint", data: checkpoint.data };
  }
  const context = record.context;
  return context && (context.recipient === null || context.recipient === resourceId)
    ? { ...position, kind: "context", text: context.text } : { ...position, kind: "position" };
}

/** A valid checkpoint follows its prefix, so the successor exists even with no remaining messages. */
export function retainedStart(index: readonly TimelinePosition[], checkpoint: AgentTimelineSnapshot["checkpoint"]): number {
  if (!checkpoint) return 0;
  const boundary = index.findIndex(record => record.id === checkpoint.data.compactedThrough);
  const end = index.findIndex(record => record.id === checkpoint.record.id);
  if (boundary < 0 || end <= boundary)
    throw new ContextProjectionError("The context checkpoint boundary is not a preceding record on this path.");
  return boundary + 1;
}

/** A response may start before the retained interval. Read only its intervening positions to validate the cut in projected order. */
function boundaryPrelude(index: readonly RecordInfo[], path: readonly TimelineEntry[], boundary: number): string[] {
  if (!boundary) return [];
  const positions = new Map(index.map((record, position) => [record.id, position]));
  let start = boundary;
  for (const record of path) {
    if (record.kind !== "execution" || record.block.phantom) continue;
    const origin = record.block.requestParentId;
    const position = origin === null ? -1 : positions.get(origin);
    if (position !== undefined) start = Math.min(start, position + 1);
  }
  return index.slice(start, boundary).map(record => record.id);
}

/** Body projection operates on the retained interval; ancestry validation uses the complete metadata path. */
export function projectTimeline({ path, checkpoint }: AgentTimelineSnapshot, index: readonly TimelinePosition[], prelude = 0): AgentContext {
  const positions = new Map(index.map((record, position) => [record.id, position]));
  const local = new Map(path.map((record, position) => [record.id, position]));
  const responses = new Map<string, ExecutionEntry[]>();
  const reasons = new Map<string, string>();
  for (const record of path) {
    if (record.kind === "pruning") {
      for (const [id, reason] of Object.entries(record.data.reasons)) {
        const position = positions.get(id);
        if (position === undefined || position >= positions.get(record.id)!)
          throw new ContextProjectionError("The removed tool call does not precede its pruning record.");
        reasons.set(id, reason);
      }
      continue;
    }
    if (record.kind !== "execution") continue;
    const { block } = record;
    const blocks = responses.get(block.responseId) ?? [];
    blocks.push(record); responses.set(block.responseId, blocks);
  }
  const after = new Map<string | null, ExecutionEntry[][]>();
  for (const blocks of responses.values()) {
    const origin = blocks[0]!.block.requestParentId;
    const position = origin === null ? -1 : positions.get(origin);
    if (position === undefined || blocks.some(item => item.block.requestParentId !== origin || position >= positions.get(item.id)!))
      throw new ContextProjectionError("Response request origin is not a preceding record on this path.");
    const groups = after.get(origin) ?? [];
    blocks.sort((a, b) => a.block.ordinal - b.block.ordinal);
    groups.push(blocks); after.set(origin, groups);
  }
  const groups: ContextGroup[] = [];
  const emit = (origin: string | null) => {
    for (const blocks of after.get(origin) ?? []) {
      const resultRecords = new Map<string, ExecutionEntry>();
      const removed = new Map<string, string>();
      const removedRecords = new Map<string, ExecutionEntry>();
      const submitted = new Set<string>();
      for (const record of blocks) {
        const { block } = record;
        if (record.submitted && block.kind === "toolcall") submitted.add(block.callId);
        if (block.kind !== "toolcall" || block.phantom || !block.outcome) continue;
        const reason = reasons.get(record.id);
        if (reason) {
          const annotation = removedToolCall(record.sequence, block.name, block.outcome.kind, reason);
          removed.set(block.callId, annotation);
          removedRecords.set(annotation, record);
        } else resultRecords.set(block.callId, record);
      }
      const response = responseMessages(blocks.map(({ block }) => block), submitted);
      const items = applyPruning(response, removed);
      const indices = blocks.map(record => local.get(record.id)!);
      if (items.length) groups.push({ items, first: Math.min(...indices), last: Math.max(...indices),
        startRecord: origin, resultRecords, removedRecords,
      });
    }
  };
  emit(null);
  for (const origin of after.keys()) if (origin !== null && !local.has(origin)) emit(origin);
  for (const [index, record] of path.entries()) {
    if (record.kind === "input") groups.push({ first: index, last: index, items: [projectInputMessage(record.data)] });
    if (record.kind === "context" || record.kind === "background") groups.push({ first: index, last: index, items: [{ kind: "context", parts: [{ kind: "text", text: record.text }] }] });
    emit(record.id);
  }
  if (!prelude) return { path, checkpoint, groups };
  let retaining = false;
  for (const group of groups) {
    if (group.first >= prelude) retaining = true;
    else if (group.last >= prelude || retaining)
      throw new ContextProjectionError("The context checkpoint boundary splits a response or reorders context.");
  }
  // Validation can require older records, but they are not part of the retained timeline.
  const retained = groups.filter(group => group.first >= prelude);
  for (const group of retained) { group.first -= prelude; group.last -= prelude; }
  return { path: path.slice(prelude), checkpoint, groups: retained };
}

import type { ModelBlock, ModelLiveBlock, RecordInfo, SessionRecord } from "@asterism-app/sdk/contracts";
import { decodeExecution, ContextPruning, ContextCheckpoint, AgentInputMessage, type AgentMessageSender, type AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { turnMetrics, type TurnMeasurement, type TurnMetricsData } from "./turn-metrics.ts";
import { diagnosticFeedback, type ConversationFeedback, type MaintenanceActivity, type MaintenanceOperation, type MaintenanceOutcome, type InlineFeedback } from "../feedback.ts";
import { belongsToConversation, type HistoryBoundary } from "./history-window.ts";
import { checkpointDisplay, type CheckpointDisplay } from "../checkpoint-display.ts";
import { isFinalReply } from "../response-messages.ts";

type DisplayBlock<T = ModelBlock> = T extends ModelBlock ? Omit<T, "source" | "requestParentId" | "continuation" | "completion" | "summary"> : never;
type SavedBlock = DisplayBlock & {
  /** Generation failed before this block finished forming; a tool outcome is not a generation failure. */
  id: string; createdAt: string; generationFailed?: true;
  /** Computed before windowing and filtering, so even a retained fragment knows whether its response is a final reply. */
  finalReply?: boolean;
};
export type TimelineItem = SavedBlock | ModelLiveBlock
  | { kind: "message"; id: string; createdAt: string; parts: readonly AgentInputPart[]; sender: AgentMessageSender; startsTurn?: boolean }
  | { kind: "checkpoint" | "checkpoint-boundary"; id: string; checkpoint: CheckpointDisplay }
  | { kind: "maintenance"; id: string; operation: MaintenanceOperation; removed?: number;
      status: MaintenanceOutcome; details?: MaintenanceActivity["details"] }
  | ({ kind: "turn-metrics"; id: string; metrics: TurnMetricsData } & Omit<TurnMeasurement, "nextInputId" | "metrics">)
  | { kind: "conversation-process"; id: string; content: readonly ("text" | "thinking")[]; tools: readonly Extract<SavedBlock | ModelLiveBlock, { kind: "toolcall" }>[]; summary: ProcessSummary; open: boolean }
  | ({ kind: "notice" } & InlineFeedback);
export type NoticeItem = Extract<TimelineItem, { kind: "notice" | "maintenance" }>;
export function noticeLevel(item: NoticeItem): InlineFeedback["level"] {
  if (item.kind === "notice") return item.level;
  if (item.status === "failed") return "error";
  return item.status === "fallback" ? "warning" : "info";
}
/** Folded items by what happened; each item counts in exactly one field, and successful tool calls appear only as tools. */
export interface ProcessSummary { errors: number; warnings: number; partial: number; notices: number; compactions: number }
/** Saved and live model blocks; notices may carry a responseId but are not blocks. */
export function isModelBlock(item: TimelineItem): item is SavedBlock | ModelLiveBlock {
  return "ordinal" in item;
}
export function timelineKey(item: TimelineItem | Pick<ModelBlock, "responseId" | "ordinal">): string {
  return "ordinal" in item ? JSON.stringify([item.responseId, item.ordinal]) : item.id;
}
/** Generating: only live blocks (not yet persisted, without createdAt) that have not ended; saved incomplete blocks do not count as generating. */
export function generating(item: TimelineItem): boolean {
  return (item.kind === "text" || item.kind === "thinking") && !("createdAt" in item) && item.endedAt === null;
}
/** Display content excludes provider continuation and request diagnostics; original records remain available to history readers. */
export function savedTimelineBlock(record: Pick<SessionRecord, "id" | "createdAt">, block: ModelBlock): SavedBlock {
  const { source: _source, requestParentId: _parent, continuation: _continuation, completion: _completion, ...display } = block;
  if (display.kind === "thinking") {
    const { summary, ...thinking } = display;
    return { ...thinking, text: thinking.text || summary, id: record.id, createdAt: record.createdAt };
  }
  return { ...display, id: record.id, createdAt: record.createdAt };
}
type ObservedBlock = ModelBlock & { id: string; createdAt: string };
type RecordedItem = ObservedBlock | Extract<TimelineItem, { kind: "message" | "maintenance" }>;
function item(record: SessionRecord, source: string, group: string | null): RecordedItem | null {
  if (!belongsToConversation(record, source, group)) return null;
  const checkpoint = ContextCheckpoint.decode(record);
  if (checkpoint?.status === "known") return { kind: "maintenance", operation: "compaction", id: record.id, status: "completed" };
  const pruning = ContextPruning.decode(record);
  if (pruning?.status === "known") return { kind: "maintenance", operation: "pruning", id: record.id, status: "completed",
    removed: Object.keys(pruning.data.reasons).length };
  const message = AgentInputMessage.decode(record);
  if (message?.status === "known") return { kind: "message", id: record.id, createdAt: record.createdAt, parts: message.data.parts, sender: message.data.sender, startsTurn: message.data.startsTurn };
  const execution = decodeExecution(record);
  if (execution?.status === "known") return { ...execution.data.block, id: record.id, createdAt: record.createdAt };
  return null;
}
/** Reading retains display values and anchor identities, not a second copy of raw records and diagnostic payloads. */
export interface ConversationProjection {
  entries: readonly { id: string; value: TimelineItem | null }[];
  keys: ReadonlySet<string>;
  responseNotices: ReadonlyMap<string, Extract<TimelineItem, { kind: "notice" }>>;
  turns: readonly TurnMeasurement[];
  boundary: HistoryBoundary | null;
  /** True when the reading window stopped mid-turn before a newer unloaded chunk; suppresses a partial trailing turn footer. */
  tailCutMidTurn?: boolean;
}
export interface SavedTimeline { items: readonly TimelineItem[]; keys: ReadonlySet<string>; tail: TimelineItem | null }
type ProjectionOptions = {
  group?: string | null;
  boundary?: HistoryBoundary | null;
  from?: string;
  /** Checkpoint record when the reading window reached startId while the later occurrence lies outside the active window. */
  boundaryRecord?: SessionRecord;
  /** True when the active window ends mid-turn before an unloaded later chunk. */
  tailCutMidTurn?: boolean;
};

/** Decode and measure while bodies are owned by the read, then release all non-display history. */
export function projectConversation(path: readonly RecordInfo[], source: string, options: ProjectionOptions = {},
  bodies: readonly SessionRecord[] = path.filter((record): record is SessionRecord => "data" in record)): ConversationProjection {
  const group = options.group ?? null;
  const byId = new Map(bodies.map(record => [record.id, record]));
  const startId = options.from ?? options.boundary?.startId;
  const start = startId ? path.findIndex(record => record.id === startId) : 0;
  if (start < 0) throw new Error("The conversation checkpoint boundary is not on the current timeline.");
  const values = path.map(info => { const record = byId.get(info.id); return record ? item(record, source, group) : null; });
  const responses = new Map<string, ObservedBlock[]>();
  for (const value of values) {
    if (!value || !("ordinal" in value)) continue;
    const blocks = responses.get(value.responseId) ?? [];
    blocks.push(value); responses.set(value.responseId, blocks);
  }
  const presentation = new Map<string, Pick<SavedBlock, "generationFailed" | "finalReply">>();
  const responseNotices = new Map<string, Extract<TimelineItem, { kind: "notice" }>>();
  for (const [responseId, blocks] of responses) {
    const terminal = blocks.find(block => block.completion?.termination);
    const termination = terminal?.completion?.termination;
    const finalReply = isFinalReply(blocks);
    for (const block of blocks) {
      const generationFailed = termination?.reason === "failed" && !block.complete
        && (block.kind !== "toolcall" || block.input === null);
      presentation.set(timelineKey(block), { finalReply, ...(generationFailed && { generationFailed: true }) });
    }
    if (termination?.reason === "failed") {
      const last = blocks.at(-1)!;
      responseNotices.set(responseId, { kind: "notice", id: `response-error:${responseId}`, afterNodeId: last.id,
        ...diagnosticFeedback({ ...termination, level: "error", responseId }) });
    }
  }
  const keys = new Set<string>();
  const visibleTurns = new Set<string>();
  const entries: { id: string; value: TimelineItem | null }[] = [];
  // The checkpoint belongs immediately before startId.
  if (options.boundary && startId === options.boundary.startId) {
    const record = byId.get(options.boundary.checkpointId) ?? options.boundaryRecord;
    const checkpoint = record && belongsToConversation(record, source, group) ? ContextCheckpoint.decode(record) : null;
    if (checkpoint?.status !== "known") throw new Error("The conversation boundary checkpoint could not be decoded.");
    const id = `checkpoint-boundary:${options.boundary.checkpointId}`;
    entries.push({ id, value: { kind: "checkpoint-boundary", id, checkpoint: checkpointDisplay(checkpoint.data) } });
  }
  let inputId: string | null = null;
  for (const [index, record] of path.entries()) {
    const original = values[index]!;
    const value = original && "ordinal" in original
      ? { ...savedTimelineBlock(original, original), ...presentation.get(timelineKey(original)) } : original;
    if (value) keys.add(timelineKey(value));
    if (value?.kind === "message" && value.startsTurn) inputId = value.id;
    if (index < start) continue;
    if (value && value.kind !== "maintenance" && inputId) visibleTurns.add(inputId);
    // A checkpoint at the very start is already represented by its expandable separator.
    entries.push({ id: record.id, value: record.id === options.boundary?.checkpointId && record.id === startId ? null : value });
  }
  return { entries, keys, responseNotices, boundary: options.boundary ?? null,
    turns: turnMetrics(bodies, source, group).filter(turn => visibleTurns.has(turn.inputId)),
    ...(options.tailCutMidTurn ? { tailCutMidTurn: true } : {}) };
}

/** Transient feedback and execution state can change without rereading or retaining raw history bodies. */
export function conversationTimeline(projection: ConversationProjection, running: boolean, feedback: readonly ConversationFeedback[] = []): SavedTimeline {
  const after = new Map<string | null, TimelineItem[]>();
  for (const notice of projection.responseNotices.values()) after.set(notice.afterNodeId, [...after.get(notice.afterNodeId) ?? [], notice]);
  for (const value of feedback) {
    const items = after.get(value.afterNodeId) ?? [];
    if ("operation" in value) {
      const { operation, id, status, details } = value;
      if (status === "running") continue;
      items.push({ kind: "maintenance", operation, id, status, ...(details && { details }) });
    } else {
      if (value.responseId && projection.responseNotices.get(value.responseId)?.code === value.code) continue;
      items.push({ ...value, kind: "notice" });
    }
    after.set(value.afterNodeId, items);
  }
  const saved: TimelineItem[] = projection.boundary ? [] : [...(after.get(null) ?? [])];
  for (const entry of projection.entries) {
    if (entry.value) saved.push(entry.value);
    saved.push(...(after.get(entry.id) ?? []));
  }
  const summaries = projection.turns.filter(turn => !running || !turn.incomplete || turn.nextInputId !== null);
  const before = new Map(summaries.map(turn => [turn.nextInputId, turn]));
  const measured = (turn: TurnMeasurement): TimelineItem => ({
    kind: "turn-metrics", id: `turn-metrics:${turn.inputId}`, inputId: turn.inputId, metrics: turn.metrics,
    changes: turn.changes, sent: turn.sent, scheduled: turn.scheduled, incomplete: turn.incomplete,
    replyMarkdown: turn.replyMarkdown, replyCreatedAt: turn.replyCreatedAt, replyModel: turn.replyModel,
  });
  const items = saved.flatMap(value => {
    const turn = value.kind === "message" ? before.get(value.id) : undefined;
    return turn ? [measured(turn), value] : [value];
  });
  const last = projection.tailCutMidTurn ? undefined : before.get(null);
  return { items, keys: projection.keys, tail: last ? measured(last) : null };
}

/** Actual blocks come from the current path; local history readers use the same projection as remote conversation reads. */
export function savedTimeline(path: readonly SessionRecord[], source: string, running: boolean, feedback: readonly ConversationFeedback[] = [],
  options: ProjectionOptions = {}): SavedTimeline {
  return conversationTimeline(projectConversation(path, source, options), running, feedback);
}

/** Live blocks follow saved items using response identity; the same block is not displayed twice once persisted. */
export function withLive(saved: SavedTimeline, live: readonly ModelLiveBlock[]): TimelineItem[] {
  const active = new Map(live.map(block => [timelineKey(block), block]));
  return [...saved.items.map(item => isModelBlock(item) && "outcome" in item && item.outcome === null
    ? active.get(timelineKey(item)) ?? item : item),
    ...live.filter(block => !saved.keys.has(timelineKey(block))), ...(saved.tail ? [saved.tail] : [])];
}

export interface LiveTimelineState {
  blocks: readonly ModelLiveBlock[];
  retaining: boolean;
  visible: readonly ModelLiveBlock[];
  active: boolean;
}
/** Keep the running tail open with its blocks until the replacement history can
 * distinguish final text from process details, even if execution has stopped. */
export function liveTimeline(previous: LiveTimelineState | null, blocks: readonly ModelLiveBlock[], retaining: boolean, running: boolean): LiveTimelineState {
  const active = running || (retaining && previous?.active === true);
  if (previous?.blocks === blocks && previous.retaining === retaining && previous.active === active) return previous;
  const visible = retaining && previous
    ? [...new Map([...previous.visible, ...blocks].map(block => [timelineKey(block), block])).values()]
    : blocks;
  return { blocks, retaining, visible, active };
}

export interface ConversationOutput {
  live: LiveTimelineState;
  /** Representatives for ordering, folding and presence, not the current content of a streaming row. */
  slots: readonly ModelLiveBlock[];
  updates: ReadonlyMap<TimelineItem, ModelLiveBlock>;
}

export function streamingRow(item: TimelineItem): boolean {
  return generating(item) || (item.kind === "toolcall" && "state" in item);
}

/** Text and thinking occupy a row from generation start; settlement can remove blank thinking.
 * Tool drafts and running results belong to the row, but the tool identity also feeds process summaries. */
function sameLiveSlot(slot: ModelLiveBlock, block: ModelLiveBlock): boolean {
  if (slot.responseId !== block.responseId || slot.ordinal !== block.ordinal || slot.kind !== block.kind) return false;
  if (slot.kind === "toolcall" && block.kind === "toolcall") {
    return slot.state === block.state && slot.name === block.name && slot.invocation === block.invocation;
  }
  return generating(slot) && generating(block);
}

/** Compare only live blocks. Keep the structural input stable across content updates, including
 * when the previous content is retained until a pending history read has caught up. */
export function conversationOutput(previous: ConversationOutput | null, blocks: readonly ModelLiveBlock[],
  retaining: boolean, running: boolean): ConversationOutput {
  const live = liveTimeline(previous?.live ?? null, blocks, retaining, running);
  if (previous?.live === live) return previous;
  const slots = previous?.slots;
  if (!slots || slots.length !== live.visible.length) return { live, slots: live.visible, updates: new Map() };
  const updates = new Map<TimelineItem, ModelLiveBlock>();
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!, block = live.visible[i]!;
    if (slot === block) continue;
    if (!sameLiveSlot(slot, block)) return { live, slots: live.visible, updates: new Map() };
    updates.set(slot, block);
  }
  return { live, slots, updates };
}

/** Show thinking from generation start, but keep a finished row only if it has readable content. */
export function displayedTimeline(items: readonly TimelineItem[]): TimelineItem[] {
  return items.filter(item => item.kind !== "thinking" || generating(item) || item.text.trim() !== "");
}

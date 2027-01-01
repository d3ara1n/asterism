import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import type { RecordInfo, SessionRecord } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, executionRecordIds } from "@asterism-app/builtin-api/contracts";
import { agentCheckpointRead } from "../context-projection";
import { turnStartRead } from "../input-message";
import { agentStepsRead, type AgentStepsSnapshot, type StepsPrefixCache } from "../steps/projection";
import { readRecordsAsync, type RecordRead } from "../../shared/record-reading";
import { belongsToConversation, conversationRecordIds, type ConversationHistoryWindow } from "./history-window";
import { timelineIndex } from "./history-observation";
import { inputPreview, type InputPreview } from "./navigation";
import { projectConversation, type ConversationProjection } from "./timeline";

const previewBatchSize = 128;
const stepsWindowSize = 32;
const stepsRefreshLimit = 64;

/** Reading windows belong to the conversation view; history and diagnostics choose their own generic record ranges. */
export function readConversation(snapshot: RendererSessionSnapshot, window: ConversationHistoryWindow, signal?: AbortSignal, manualThrough?: string | null) {
  const { source, group, positions, query: conversation } = window;
  const index = group === null ? timelineIndex(snapshot).path : snapshot.records.index(positions);
  function* read(): RecordRead<ConversationReading> {
    // A run has its own complete history: compaction affects model input, not the review boundary.
    const { checkpoint, start } = group === null
      ? yield* agentCheckpointRead(index, source, undefined, group)
      : { checkpoint: null, start: 0 };
    const isTurnRecord = (record: RecordInfo) => belongsToConversation(record, source, group)
      && (record.contract.id === AgentInputMessage.id || executionRecordIds.includes(record.contract.id));
    // If only maintenance events separate the cut and its checkpoint, the separator is the first row.
    let first = start;
    if (checkpoint) {
      while (index[first]!.id !== checkpoint.record.id && !isTurnRecord(index[first]!)) first++;
    }
    const range = window.observe(index, checkpoint ? { checkpointId: checkpoint.record.id, startId: index[first]!.id } : null,
      checkpoint !== null && checkpoint.data.compactedThrough === manualThrough);
    // A separator alone needs no turn history. A reply after it can still belong to a compacted input.
    const before = range.before;
    const query = { ...positions, from: range.from, before };
    const visible = !before && range.from === index[0]?.id ? index : snapshot.records.index(query);
    const firstContent = visible.find(isTurnRecord);
    const turn = firstContent ? yield* turnStartRead(source, firstContent.id, group) : null;
    // Extend the measurement range only for a partial turn; the display range stays pinned.
    const from = turn && turn.id !== firstContent?.id ? turn.id : range.from;
    const path = from === range.from ? visible : snapshot.records.index({ ...query, from });
    // Metadata keeps every positional anchor; unrelated resource bodies never enter the conversation read.
    const bodies = yield { ...conversation, from, before, contracts: conversationRecordIds };

    // When the reading window reaches startId while later chunks are evicted, fetch the boundary checkpoint body directly.
    let boundaryRecord: SessionRecord | undefined;
    if (range.boundary && range.from === range.boundary.startId
      && !bodies.some(record => record.id === range.boundary!.checkpointId)) {
      const fetched = yield { ...conversation, ids: [range.boundary.checkpointId] };
      boundaryRecord = fetched[0];
    }

    // When the window stops before newer chunks, emit the trailing turn footer only if the cut aligns with a new turn.
    let tailCutMidTurn = false;
    if (before) {
      const nextInfo = index.find(record => record.id === before);
      if (nextInfo && belongsToConversation(nextInfo, source, group) && nextInfo.contract.id === AgentInputMessage.id) {
        const [nextRecord] = yield { ...conversation, ids: [before] };
        const decoded = nextRecord ? AgentInputMessage.decode(nextRecord) : null;
        tailCutMidTurn = !(decoded?.status === "known" && decoded.data.startsTurn);
      } else {
        tailCutMidTurn = true;
      }
    }

    return {
      projection: projectConversation(path, source, { ...range, group, boundaryRecord, tailCutMidTurn }, bodies),
      index,
      ...range,
    };
  }
  return readRecordsAsync(read(), query => snapshot.records.all(query, { signal }), signal);
}

/** The card's outline covers the same timeline as its rows, without the residency cut. */
export async function readConversationView(snapshot: RendererSessionSnapshot, window: ConversationHistoryWindow, signal?: AbortSignal, manualThrough?: string | null) {
  const reading = await readConversation(snapshot, window, signal, manualThrough);
  const { boundary, projection, index, from, earlier, later } = reading;
  const query = { ...window.query, contracts: [AgentInputMessage.id] };
  const inputs = snapshot.records.index({ ...query, ...(boundary && { from: boundary.startId }) });
  const cache = window.inputPreviews;
  for (const { id, value } of projection.entries) {
    if (value?.kind === "message" && !cache.has(id)) cache.set(id, inputPreview(id, value));
  }
  const missing = inputs.filter(input => !cache.has(input.id)).map(input => input.id);
  // Project each batch before requesting the next so the outline never holds all input bodies at once.
  for (let offset = 0; offset < missing.length; offset += previewBatchSize) {
    const ids = missing.slice(offset, offset + previewBatchSize);
    const records = await snapshot.records.all({ ...query, ids }, { signal });
    signal?.throwIfAborted();
    for (const record of records) {
      const input = AgentInputMessage.decode(record);
      cache.set(record.id, input?.status === "known" ? inputPreview(record.id, input.data) : null);
    }
  }

  // The window can start in a reply and contain no input rows at all.
  const first = earlier ? index.find(record => record.id === from)!.sequence : 0;
  const chapters: InputPreview[] = [];
  let preceding = 0;
  for (const input of inputs) {
    const preview = cache.get(input.id);
    if (!preview) continue;
    if (input.sequence < first) preceding++;
    chapters.push(preview);
  }
  return { ...reading, outline: { chapters, preceding, later } };
}

/**
 * Logical timeline read for the Agent's active Steps HUD.
 * Runs independently of the conversation viewport window so scrolling, evicting, or teleporting never affects Steps.
 */
export function readAgentSteps(
  snapshot: RendererSessionSnapshot,
  agentId: string,
  cache: StepsPrefixCache,
  signal?: AbortSignal,
): Promise<AgentStepsSnapshot | null> {
  const query = { scope: "timeline" as const, source: agentId, group: null, contracts: [AgentInputMessage.id, ...executionRecordIds] };
  const index = snapshot.records.index(query);
  function* read(): RecordRead<AgentStepsSnapshot | null> {
    if (index.length === 0) return null;
    const cachedBefore = cache.entry?.before;
    const cachedIdx = cachedBefore ? index.findIndex(record => record.id === cachedBefore) : -1;
    const fromIdx = cachedIdx >= 0 && index.length - cachedIdx <= stepsRefreshLimit
      ? cachedIdx
      : Math.max(0, index.length - stepsWindowSize);
    const from = index[fromIdx]!.id;
    const loaded = yield { ...query, from };
    return yield* agentStepsRead(index, agentId, { loaded, from, cache });
  }
  return readRecordsAsync(read(), page => snapshot.records.all({ ...page, source: agentId, group: null }, { signal }), signal);
}

export interface ConversationReading extends ReturnType<ConversationHistoryWindow["observe"]> {
  projection: ConversationProjection;
  index: readonly RecordInfo[];
}

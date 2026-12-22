import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import type { RecordInfo, SessionRecord } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, executionRecordIds } from "@asterism-app/builtin-api/contracts";
import { agentCheckpointRead } from "../context-projection";
import { turnStartRead } from "../input-message";
import { agentStepsRead, type AgentStepsSnapshot, type StepsPrefixCache } from "../steps/projection";
import { readRecordsAsync, type RecordRead } from "../../shared/record-reading";
import { conversationRecordIds, type ConversationHistoryWindow } from "./history-window";
import { inputPreview, type InputPreview } from "./navigation";
import { projectConversation, type ConversationProjection } from "./timeline";

const previewBatchSize = 128;
const stepsWindowSize = 32;
const stepsRefreshLimit = 64;

/** Reading windows belong to the conversation view; history and diagnostics choose their own generic record ranges. */
export function readConversation(snapshot: RendererSessionSnapshot, window: ConversationHistoryWindow, signal?: AbortSignal, manualThrough?: string | null) {
  const { agentId } = window;
  const index = snapshot.records.index({ scope: "timeline" });
  function* read(): RecordRead<ConversationReading> {
    const { checkpoint, start } = yield* agentCheckpointRead(index, agentId);
    const isTurnRecord = (record: RecordInfo) => record.source?.resource?.id === agentId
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
    const query = { scope: "timeline" as const, from: range.from, before };
    const visible = snapshot.records.index(query);
    const firstContent = visible.find(isTurnRecord);
    const turn = firstContent ? yield* turnStartRead(agentId, firstContent.id) : null;
    // Extend the measurement range only for a partial turn; the display range stays pinned.
    const from = turn && turn.id !== firstContent?.id ? turn.id : range.from;
    const path = from === range.from ? visible : snapshot.records.index({ ...query, from });
    // Metadata keeps every positional anchor; unrelated resource bodies never enter the conversation read.
    const bodies = yield { ...query, from, source: agentId, contracts: conversationRecordIds };

    // When the reading window reaches startId while later chunks are evicted, fetch the boundary checkpoint body directly.
    let boundaryRecord: SessionRecord | undefined;
    if (range.boundary && range.from === range.boundary.startId
      && !bodies.some(record => record.id === range.boundary!.checkpointId)) {
      const fetched = yield { scope: "timeline", ids: [range.boundary.checkpointId] };
      boundaryRecord = fetched[0];
    }

    // When the window stops before newer chunks, emit the trailing turn footer only if the cut aligns with a new turn.
    let tailCutMidTurn = false;
    if (before) {
      const nextInfo = index.find(record => record.id === before);
      if (nextInfo?.source?.resource?.id === agentId && nextInfo.contract.id === AgentInputMessage.id) {
        const [nextRecord] = yield { scope: "timeline", ids: [before] };
        const decoded = nextRecord ? AgentInputMessage.decode(nextRecord) : null;
        tailCutMidTurn = !(decoded?.status === "known" && decoded.data.startsTurn);
      } else {
        tailCutMidTurn = true;
      }
    }

    return {
      projection: projectConversation(path, agentId, { ...range, boundaryRecord, tailCutMidTurn }, bodies),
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
  const inputs = snapshot.records.index({ scope: "timeline", source: window.agentId, contracts: [AgentInputMessage.id],
    ...(boundary && { from: boundary.startId }) });
  const cache = window.inputPreviews;
  for (const { id, value } of projection.entries) {
    if (value?.kind === "message" && !cache.has(id)) cache.set(id, inputPreview(id, value));
  }
  const missing = inputs.filter(input => !cache.has(input.id)).map(input => input.id);
  // Project each batch before requesting the next so the outline never holds all input bodies at once.
  for (let offset = 0; offset < missing.length; offset += previewBatchSize) {
    const ids = missing.slice(offset, offset + previewBatchSize);
    const records = await snapshot.records.all({ scope: "timeline", ids }, { signal });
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
  const index = snapshot.records.index({ scope: "timeline" });
  function* read(): RecordRead<AgentStepsSnapshot | null> {
    const relevant: RecordInfo[] = [];
    for (const record of index) {
      if (record.source?.resource?.id === agentId
        && (record.contract.id === AgentInputMessage.id || executionRecordIds.includes(record.contract.id))) {
        relevant.push(record);
      }
    }
    if (relevant.length === 0) return null;
    const cachedBefore = cache.entry?.before;
    const cachedIdx = cachedBefore ? relevant.findIndex(record => record.id === cachedBefore) : -1;
    const fromIdx = cachedIdx >= 0 && relevant.length - cachedIdx <= stepsRefreshLimit
      ? cachedIdx
      : Math.max(0, relevant.length - stepsWindowSize);
    const from = relevant[fromIdx]!.id;
    const loaded = yield {
      scope: "timeline",
      from,
      source: agentId,
      contracts: [AgentInputMessage.id, ...executionRecordIds],
    };
    return yield* agentStepsRead(index, agentId, { loaded, from, cache });
  }
  return readRecordsAsync(read(), query => snapshot.records.all(query, { signal }), signal);
}

export interface ConversationReading extends ReturnType<ConversationHistoryWindow["observe"]> {
  projection: ConversationProjection;
  index: readonly RecordInfo[];
}

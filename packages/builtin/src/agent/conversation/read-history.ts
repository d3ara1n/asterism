import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import type { RecordInfo, SessionRecord } from "@asterism-app/sdk/contracts";
import { AgentInputMessage, executionRecordIds } from "@asterism-app/builtin-api/contracts";
import { agentCheckpointRead } from "../context-projection";
import { turnStartRead } from "../input-message";
import { agentStepsRead, type AgentStepsSnapshot, type StepsPrefixCache } from "../steps/projection";
import { readRecordsAsync, type RecordRead } from "../../shared/record-reading";
import { conversationRecordIds, type ConversationHistoryWindow } from "./history-window";
import { projectConversation, type ConversationProjection } from "./timeline";

const stepsWindowSize = 32;
const stepsRefreshLimit = 64;

/** Reading windows belong to the conversation view; history and diagnostics choose their own generic record ranges. */
export function readConversation(snapshot: RendererSessionSnapshot, window: ConversationHistoryWindow, signal?: AbortSignal) {
  const { agentId } = window;
  const index = snapshot.records.index({ scope: "timeline" });
  function* read(): RecordRead<ConversationReading> {
    const checkpoint = yield* agentCheckpointRead(index, agentId);
    const range = window.observe(index, checkpoint ? { checkpointId: checkpoint.record.id, keptFrom: checkpoint.data.keptFrom } : null);
    // A partially visible turn still owns its full footer, including records preceding the visible window.
    const start = yield* turnStartRead(agentId, range.from);
    const from = start?.id ?? range.from;
    const before = range.before;
    const query = { scope: "timeline" as const, ...(from ? { from } : {}), ...(before ? { before } : {}) };
    const path = snapshot.records.index(query);
    // Metadata keeps every positional anchor; unrelated resource bodies never enter the conversation read.
    const bodies = yield { ...query, source: agentId, contracts: conversationRecordIds };

    // When the reading window reaches keptFrom while later chunks are evicted, fetch the boundary checkpoint body directly.
    let boundaryRecord: SessionRecord | undefined;
    if (range.boundary && range.from === range.boundary.keptFrom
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

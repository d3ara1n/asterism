import type { CheckpointSelection } from "./context-projection.ts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { agentInsightRead, agentMeasurementsRead } from "./context/insight.ts";
import { readRecordsAsync } from "../shared/record-reading.ts";
import { timelineIndex } from "./conversation/history-observation.ts";

/** Remote consumers own cancellation; domain read plans are also used by synchronous runtime readers. */
export function readAgentInsight(snapshot: RendererSessionSnapshot, agentId: string, signal?: AbortSignal, selection?: CheckpointSelection) {
  return readRecordsAsync(agentInsightRead(snapshot.records.index({ scope: "timeline" }), agentId, selection),
    query => snapshot.records.all(query, { signal }), signal);
}

export function readAgentMeasurements(snapshot: RendererSessionSnapshot, agentId: string, signal?: AbortSignal, selection?: CheckpointSelection) {
  return readRecordsAsync(agentMeasurementsRead(timelineIndex(snapshot).path, agentId, selection),
    query => snapshot.records.all(query, { signal }), signal);
}

import { useCallback } from "react";
import type { RecordInfo } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { AgentInputMessage, ContextCheckpoint, ContextPruning, executionRecordIds } from "@asterism-app/builtin-api/contracts";
import { observeRecords, usePresentedObservation, type HistoryObservation } from "../../shared/history-observation.ts";
import type { ConversationFeedback } from "../feedback.ts";
import { conversationRecordIds } from "./history-window.ts";

type HistoryRead = "conversation" | "steps" | "measurements";
type TimelineIndex = {
  path: readonly RecordInfo[];
  bySource: Map<string, RecordInfo[]>;
  positions: Map<string, RecordInfo>;
};

/** All mounted readers of one observation share the metadata scan, never record bodies. */
const indexes = new WeakMap<RendererSessionSnapshot, TimelineIndex>();
export function timelineIndex(snapshot: RendererSessionSnapshot): TimelineIndex {
  const known = indexes.get(snapshot);
  if (known) return known;
  const path = snapshot.records.index({ scope: "timeline" });
  const bySource = new Map<string, RecordInfo[]>();
  const positions = new Map<string, RecordInfo>();
  for (const record of path) {
    positions.set(record.id, record);
    const source = record.source?.resource?.id;
    if (!source || !conversationRecordIds.includes(record.contract.id)) continue;
    const list = bySource.get(source);
    if (list) list.push(record);
    else bySource.set(source, [record]);
  }
  const index = { path, bySource, positions };
  indexes.set(snapshot, index);
  return index;
}

function contributes(record: RecordInfo, read: HistoryRead, group: string | null) {
  const contract = record.contract.id;
  // Measurements search executions and pruning across groups, but only ungrouped checkpoints.
  if (read === "measurements") return executionRecordIds.includes(contract) || contract === ContextPruning.id
    || (contract === ContextCheckpoint.id && record.group === undefined);
  if ((record.group ?? null) !== group) return false;
  return read === "conversation" || contract === AgentInputMessage.id || executionRecordIds.includes(contract);
}

/** A record fixes its ancestry. Only pending results can change inside that prefix.
 * Feedback can also require positions beyond the last record written by this Agent. */
export function observeHistory(previous: HistoryObservation | null, snapshot: RendererSessionSnapshot | null, source: string,
  read: HistoryRead, group: string | null = null, feedback: readonly ConversationFeedback[] = []): HistoryObservation | null {
  if (!snapshot) return null;
  const { bySource, positions } = timelineIndex(snapshot);
  let last: RecordInfo | undefined;
  const pending: string[] = [];
  for (const record of bySource.get(source) ?? []) {
    if (!contributes(record, read, group)) continue;
    last = record;
    if (record.pending) pending.push(record.id);
  }
  if (read === "conversation") {
    for (const entry of feedback) {
      const anchor = entry.afterNodeId === null ? undefined : positions.get(entry.afterNodeId);
      if (group !== null && (anchor?.source?.resource?.id !== source || anchor.group !== group)) continue;
      if (anchor && (!last || anchor.sequence > last.sequence)) last = anchor;
    }
  }
  return observeRecords(previous, snapshot, JSON.stringify([source, read, group, last?.id, pending]));
}

/** The fixed read handle lives only with the mounted reader, not with retained window state. */
export function useHistoryObservation(snapshot: RendererSessionSnapshot | null, source: string,
  read: HistoryRead, group: string | null = null, feedback?: readonly ConversationFeedback[]) {
  const observation = usePresentedObservation<HistoryObservation>(useCallback(previous =>
    observeHistory(previous, snapshot, source, read, group, feedback), [snapshot, source, read, group, feedback]));
  return observation?.snapshot ?? null;
}

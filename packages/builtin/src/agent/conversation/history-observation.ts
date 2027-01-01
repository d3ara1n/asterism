import { useCallback } from "react";
import type { RecordInfo } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { AgentInputMessage, ContextCheckpoint, ContextPruning, executionRecordIds } from "@asterism-app/builtin-api/contracts";
import { observeRecords, usePresentedObservation, type HistoryObservation } from "../../shared/history-observation.ts";
import type { ConversationFeedback } from "../feedback.ts";
import { conversationRecordIds } from "./history-window.ts";

type HistoryRead = "conversation" | "steps" | "measurements";
const observedContracts = {
  conversation: conversationRecordIds,
  steps: [AgentInputMessage.id, ...executionRecordIds],
  measurements: [ContextPruning.id, ContextCheckpoint.id, ...executionRecordIds],
};

/** Only actual readers need the full path for checkpoint boundaries. Observers do not own it. */
const paths = new WeakMap<RendererSessionSnapshot, WeakRef<readonly RecordInfo[]>>();
export function timelinePath(snapshot: RendererSessionSnapshot): readonly RecordInfo[] {
  const known = paths.get(snapshot)?.deref();
  if (known) return known;
  const path = snapshot.records.index({ scope: "timeline" });
  paths.set(snapshot, new WeakRef(path));
  return path;
}

/** A record fixes its ancestry. Only pending results can change inside that prefix.
 * Feedback can also require positions beyond the last record written by this Agent. */
export function observeHistory(previous: HistoryObservation | null, snapshot: RendererSessionSnapshot | null, source: string,
  read: HistoryRead, group: string | null = null, feedback: readonly ConversationFeedback[] = []): HistoryObservation | null {
  if (!snapshot) return null;
  const records = snapshot.records.index({ scope: "timeline", source, contracts: observedContracts[read],
    group: read === "measurements" ? undefined : group });
  let last: RecordInfo | undefined;
  const pending: string[] = [];
  for (const record of records) {
    // Measurements use executions and pruning across groups, but only ungrouped checkpoints.
    if (read === "measurements" && record.contract.id === ContextCheckpoint.id && record.group !== undefined) continue;
    last = record;
    if (record.pending) pending.push(record.id);
  }
  if (read === "conversation" && feedback.length) {
    const ids = feedback.flatMap(entry => entry.afterNodeId === null ? [] : [entry.afterNodeId]);
    const anchor = snapshot.records.lastInfo({ scope: "timeline", ids, ...(group === null ? {} : { source, group }) });
    if (anchor && (!last || anchor.sequence > last.sequence)) last = anchor;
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

import { useCallback } from "react";
import type { RecordInfo } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { AgentInputMessage, ContextCheckpoint, ContextPruning, executionRecordIds } from "@asterism-app/builtin-api/contracts";
import { retainsTimeline, usePresentedObservation } from "../../shared/history-observation.ts";
import type { ConversationFeedback } from "../feedback.ts";
import { conversationRecordIds } from "./history-window.ts";

type HistoryRead = "conversation" | "steps" | "measurements";
interface HistoryObservation {
  snapshot: RendererSessionSnapshot;
  source: string;
  read: HistoryRead;
  group: string | null;
  pending: string[];
}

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

/** A retained tip fixes the whole prefix, including foreign feedback positions.
 * Only previously pending results can change inside it. */
export function observeHistory(previous: HistoryObservation | null, snapshot: RendererSessionSnapshot | null, source: string,
  read: HistoryRead, group: string | null = null, feedback: readonly ConversationFeedback[] = []): HistoryObservation | null {
  if (!snapshot) return null;
  const retained = previous && previous.source === source && previous.read === read && previous.group === group
    && retainsTimeline(previous.snapshot, snapshot) ? previous : null;
  if (retained?.snapshot === snapshot) return retained;

  const { records } = snapshot;
  const pending: string[] = [];
  if (retained?.pending.length) {
    for (const record of records.index({ scope: "timeline", ids: retained.pending })) {
      if (record.pending) pending.push(record.id);
    }
  }

  // The lower bound is inclusive. The old tip is already accounted for, including any completion.
  const from = retained?.snapshot.position.nodeId ?? undefined;
  const range = { scope: "timeline" as const, from };
  let changed = !retained || pending.length !== retained.pending.length;
  for (const record of records.index({ ...range, source, contracts: observedContracts[read],
    group: read === "measurements" ? undefined : group })) {
    if (record.id === from) continue;
    // Measurements span runs, but a run's checkpoint never sets the Agent's boundary.
    if (read === "measurements" && record.contract.id === ContextCheckpoint.id && record.group !== undefined) continue;
    changed = true;
    if (record.pending) pending.push(record.id);
  }

  if (!changed && read === "conversation" && feedback.length) {
    const ids = feedback.flatMap(entry => entry.afterNodeId === null ? [] : [entry.afterNodeId]);
    changed = records.index({ ...range, ids, ...(group === null ? {} : { source, group }) }).some(record => record.id !== from);
  }
  return changed ? { snapshot, source, read, group, pending } : retained;
}

/** The fixed read handle lives only with the mounted reader, not with retained window state. */
export function useHistoryObservation(snapshot: RendererSessionSnapshot | null, source: string,
  read: HistoryRead, group: string | null = null, feedback?: readonly ConversationFeedback[]) {
  const observation = usePresentedObservation<HistoryObservation>(useCallback(previous =>
    observeHistory(previous, snapshot, source, read, group, feedback), [snapshot, source, read, group, feedback]));
  return observation?.snapshot ?? null;
}

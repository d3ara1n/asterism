import { useCallback, useMemo, useState } from "react";
import { useRendererModels, useSessionRead, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { AgentInputMessage } from "@asterism-app/builtin-api/contracts";
import type { MaintenanceActivity, InlineFeedback } from "../feedback";
import { readConversationView } from "./read-history";
import { belongsToConversation, type ConversationHistoryWindow, type ConversationLocateResult } from "./history-window";
import type { EvictionSide, RecordEvictOptions } from "../../shared/record-window";
import { displayedTimeline, liveTimeline, conversationTimeline, withLive } from "./timeline";

/** Owns the reading window and handoff from live output to saved records. */
export function useConversationHistory(snapshot: RendererSessionSnapshot | null, window: ConversationHistoryWindow,
  running: boolean, feedback: readonly InlineFeedback[],
  maintenance: readonly MaintenanceActivity[], manualThrough: string | null) {
  const read = useSessionRead(snapshot,
    useCallback((snapshot, signal) => readConversationView(snapshot, window, signal, manualThrough), [window, manualThrough]),
    { keepPrevious: true });
  const { group } = window;
  const models = useRendererModels();
  // The model service already scopes blocks to this object. Filter before retaining a live tail across reads.
  const blocks = useMemo(() => models.blocks.filter(block => (block.group ?? null) === group), [models.blocks, group]);

  const { data, status, retry } = read;
  const later = data?.later ?? false;
  const tipRunning = running && !later;
  const retaining = status === "loading" && data !== null && !later;
  const [observed, setObserved] = useState(() => liveTimeline(null, blocks, retaining, tipRunning));
  const output = liveTimeline(observed, blocks, retaining, tipRunning);
  // Adjust only when an observed input changes; React restarts this component with the new immutable state.
  if (output !== observed) setObserved(output);
  const saved = useMemo(() => data ? conversationTimeline(data.projection, output.active, feedback, maintenance) : null,
    [data, output.active, feedback, maintenance]);
  // Live blocks only attach when the reading window reaches the timeline tip; historical slices never append live output.
  const items = useMemo(() => saved ? displayedTimeline(withLive(saved, later ? [] : output.visible)) : [],
    [saved, later, output.visible]);
  // A retained read can still end at the previous input while a new turn is already working.
  const hasFooter = useMemo(() => {
    if (!saved?.tail) return false;
    if (!running || !data || !snapshot) return true;
    const latest = snapshot.records.index({ ...window.query, contracts: [AgentInputMessage.id], edge: "last", limit: 1 })[0];
    const shown = data.index.findLast(record => belongsToConversation(record, window.source, window.group) && record.contract.id === AgentInputMessage.id);
    return latest?.id === shown?.id;
  }, [saved?.tail, running, snapshot, data, window]);

  const loadEarlier = useCallback(() => {
    if (!data?.earlier || status === "loading") return false;
    if (!window.loadEarlier(data.index)) return false;
    retry();
    return true;
  }, [data, status, retry, window]);

  const loadLater = useCallback(() => {
    if (!data?.later || status === "loading") return false;
    if (!window.loadLater(data.index)) return false;
    retry();
    return true;
  }, [data, status, retry, window]);

  const locate = useCallback((targetId: string): ConversationLocateResult => {
    if (!data) return "missing";
    const outcome = window.locate(data.index, targetId);
    if (outcome === "teleported") retry();
    return outcome;
  }, [data, retry, window]);

  const jumpToLatest = useCallback(() => {
    if (!data) return false;
    if (!window.jumpToLatest(data.index)) return false;
    retry();
    return true;
  }, [data, retry, window]);

  const evict = useCallback((options: RecordEvictOptions): EvictionSide => {
    if (!data || status === "loading") return null;
    const side = window.evict(data.index, options);
    if (side) retry();
    return side;
  }, [data, status, retry, window]);

  return { read, items, activeTail: output.active, hasFooter, loadEarlier, loadLater, locate, jumpToLatest, evict };
}

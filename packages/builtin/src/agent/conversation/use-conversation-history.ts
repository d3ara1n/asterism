import { useCallback, useMemo, useState } from "react";
import { useCardPresentationActive, useRendererModels, useSessionRead, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { AgentInputMessage } from "@asterism-app/builtin-api/contracts";
import type { ConversationFeedback } from "../feedback";
import { readConversationView } from "./read-history";
import { useHistoryObservation } from "./history-observation";
import { belongsToConversation, type ConversationHistoryWindow, type ConversationLocateResult } from "./history-window";
import type { EvictionSide, RecordEvictOptions } from "../../shared/record-window";
import { conversationOutput, displayedTimeline, conversationTimeline, withLive } from "./timeline";

const noBlocks = [] as const;

/** Owns the reading window and handoff from live output to saved records. */
export function useConversationHistory(snapshot: RendererSessionSnapshot | null, window: ConversationHistoryWindow,
  running: boolean, feedback: readonly ConversationFeedback[], manualThrough: string | null) {
  const { source, group } = window;
  const presenting = useCardPresentationActive();
  const observation = useHistoryObservation(snapshot, source, "conversation", group, feedback);
  const read = useSessionRead(observation,
    useCallback((snapshot, signal) => readConversationView(snapshot, window, signal, manualThrough), [window, manualThrough]),
    { keepPrevious: true });
  const { data, status, retry } = read;
  const later = data?.later ?? false;
  const models = useRendererModels();
  // Historical windows never observe a live tail. Filter by run before retaining blocks across reads.
  const blocks = useMemo(() => !presenting || later ? noBlocks : models.blocks.filter(block => (block.group ?? null) === group),
    [presenting, later, models.blocks, group]);
  const tipRunning = running && !later;
  const retaining = status === "loading" && data !== null && !later;
  const [observed, setObserved] = useState(() => conversationOutput(null, blocks, retaining, tipRunning));
  // Do not clear a displayed tail while its history observation is paused.
  const output = presenting ? conversationOutput(observed, blocks, retaining, tipRunning) : observed;
  // Adjust only when an observed input changes; React restarts this component with the new immutable state.
  if (output !== observed) setObserved(output);
  const { live, slots, updates } = output;
  // A projection decode can recreate the feedback array. Notices are append-only; maintenance
  // keeps its identity when it changes from running to its final status.
  const feedbackKey = useMemo(() => JSON.stringify(feedback.map(item =>
    [item.id, item.afterNodeId, "operation" in item ? item.status : null])), [feedback]);
  const saved = useMemo(() => data ? conversationTimeline(data.projection, live.active, feedback) : null,
    [data, live.active, feedbackKey]);
  const items = useMemo(() => saved ? displayedTimeline(withLive(saved, slots)) : [], [saved, slots]);
  // A retained read can still end at the previous input while a new turn is already working.
  const hasFooter = useMemo(() => {
    if (!saved?.tail) return false;
    if (!running || !data || !observation) return true;
    const latest = observation.records.index({ ...window.query, contracts: [AgentInputMessage.id], edge: "last", limit: 1 })[0];
    const shown = data.index.findLast(record => belongsToConversation(record, window.source, window.group) && record.contract.id === AgentInputMessage.id);
    return latest?.id === shown?.id;
  }, [saved?.tail, running, observation, data, window]);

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

  // useSessionRead assembles a result on every render. Only its fields, not the envelope,
  // belong to the structural view shared by navigation, scrolling and the composer.
  const history = useMemo(() => ({
    read, items, activeTail: live.active, hasFooter, loadEarlier, loadLater, locate, jumpToLatest, evict,
  }), [status, data, read.error, retry, items, live.active, hasFooter, loadEarlier, loadLater, locate, jumpToLatest, evict]);
  return { history, updates };
}

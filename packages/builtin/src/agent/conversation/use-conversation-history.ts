import { useCallback, useMemo, useState } from "react";
import { useSessionRead, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import type { CompressionActivity, InlineFeedback } from "../feedback";
import { readAgentSteps, readConversation } from "./read-history";
import type { ConversationHistoryWindow, ConversationLocateResult } from "./history-window";
import type { EvictionSide } from "../../shared/record-window";
import { displayedTimeline, liveTimeline, conversationTimeline, withLive } from "./timeline";

/** Owns the reading window, independent logical steps read, and handoff from live output to saved records. */
export function useConversationHistory(snapshot: RendererSessionSnapshot | null, window: ConversationHistoryWindow,
  blocks: readonly ModelLiveBlock[], running: boolean, feedback: readonly InlineFeedback[],
  compressions: readonly CompressionActivity[]) {
  const read = useSessionRead(snapshot,
    useCallback((snapshot, signal) => readConversation(snapshot, window, signal), [window]),
    { keepPrevious: true });
  const stepsRead = useSessionRead(snapshot,
    useCallback((snapshot, signal) => readAgentSteps(snapshot, window.agentId, window.stepsPrefix, signal), [window]),
    { keepPrevious: true });

  const later = read.data?.later ?? false;
  const saved = useMemo(() => read.data ? conversationTimeline(read.data.projection, running, feedback, compressions) : null,
    [read.data, running, feedback, compressions]);
  const retaining = read.status === "loading" && read.data !== null && !later;
  const [observed, setObserved] = useState(() => liveTimeline(null, blocks, retaining));
  const output = liveTimeline(observed, blocks, retaining);
  // Adjust only when an observed input changes; React restarts this component with the new immutable state.
  if (output !== observed) setObserved(output);
  // Live blocks only attach when the reading window reaches the timeline tip; historical slices never append live output.
  const items = useMemo(() => saved ? displayedTimeline(withLive(saved, later ? [] : output.visible)) : [],
    [saved, later, output.visible]);
  const steps = stepsRead.data ?? null;

  const loadEarlier = useCallback(() => {
    if (!read.data?.earlier || read.status === "loading") return false;
    if (!window.loadEarlier(read.data.index)) return false;
    read.retry();
    return true;
  }, [read, window]);

  const loadLater = useCallback(() => {
    if (!read.data?.later || read.status === "loading") return false;
    if (!window.loadLater(read.data.index)) return false;
    read.retry();
    return true;
  }, [read, window]);

  const locate = useCallback((targetId: string): ConversationLocateResult => {
    if (!read.data) return "missing";
    const outcome = window.locate(read.data.index, targetId);
    if (outcome === "teleported") read.retry();
    return outcome;
  }, [read, window]);

  const jumpToLatest = useCallback(() => {
    if (!read.data) return false;
    if (!window.jumpToLatest(read.data.index)) return false;
    read.retry();
    return true;
  }, [read, window]);

  const evict = useCallback((options: { readonly anchorId?: string | null; readonly atBottom?: boolean }): EvictionSide => {
    if (!read.data || read.status === "loading") return null;
    const side = window.evict(read.data.index, options);
    if (side) read.retry();
    return side;
  }, [read, window]);

  return { read, items, steps, loadEarlier, loadLater, locate, jumpToLatest, evict };
}

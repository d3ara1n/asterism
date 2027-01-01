import { useMemo, useState } from "react";
import { useCardPresentationActive, type RendererSessionSnapshot } from "@asterism-app/sdk/renderer";

/** A fixed read is valid across appends, but not after its tip leaves the current path. */
export function retainsTimeline(previous: RendererSessionSnapshot, current: RendererSessionSnapshot): boolean {
  if (previous.id !== current.id) return false;
  const tip = previous.position.nodeId;
  return tip === null || tip === current.position.nodeId || current.records.index({ scope: "timeline", ids: [tip] }).length > 0;
}

export type HistoryObservation = { snapshot: RendererSessionSnapshot; key: string };

export function observeRecords(previous: HistoryObservation | null, snapshot: RendererSessionSnapshot, key: string): HistoryObservation {
  return previous?.key === key && retainsTimeline(previous.snapshot, snapshot) ? previous : { snapshot, key };
}

/** A dormant card keeps its mounted reading window, but does not start or advance an observation. */
export function usePresentedObservation<T>(select: (previous: T | null) => T | null): T | null {
  const presenting = useCardPresentationActive();
  const [previous, setPrevious] = useState<T | null>(null);
  const observation = useMemo(() => presenting ? select(previous) : previous, [presenting, select, previous]);
  if (previous !== observation) setPrevious(observation);
  return observation;
}

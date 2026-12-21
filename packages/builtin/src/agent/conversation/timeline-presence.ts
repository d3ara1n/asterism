import { useState } from "react";
import type { HistoryRange } from "./history-window";
import { isModelBlock, timelineKey, type TimelineItem } from "./timeline";

function isSavedAnchor(item: TimelineItem): boolean {
  return item.kind === "message"
    || item.kind === "conversation-process"
    || (item.kind === "maintenance" && item.status === "completed")
    || item.kind === "compression-boundary"
    || item.kind === "checkpoint"
    || (isModelBlock(item) && "createdAt" in item);
}

/**
 * Selects newly appearing timeline keys that should play an entrance animation.
 * Process and compression transitions animate whenever added; messages animate only when appended at the live tail of a monotonic timeline.
 */
export function enteringTimelineKeys(
  previous: readonly TimelineItem[],
  target: readonly TimelineItem[],
  owners: ReadonlyMap<string, string>,
): Set<string> {
  const previousKeys = new Set(previous.map(timelineKey));
  const targetKeys = new Set(target.map(timelineKey));
  const entrances = new Set<string>();
  const monotonic = previous.every(item => {
    if (!isSavedAnchor(item)) return true;
    const key = timelineKey(item);
    if (targetKeys.has(key)) return true;
    const owner = owners.get(key);
    return owner !== undefined && targetKeys.has(owner);
  });
  let tailStart = -1;
  if (monotonic) {
    for (let index = 0; index < target.length; index++) {
      const item = target[index]!;
      if (!isSavedAnchor(item)) continue;
      if (item.kind !== "message" || previousKeys.has(timelineKey(item))) tailStart = index;
    }
  }
  for (let index = 0; index < target.length; index++) {
    const item = target[index]!;
    const key = timelineKey(item);
    if (previousKeys.has(key)) continue;
    if (item.kind === "conversation-process" || item.kind === "maintenance") {
      entrances.add(key);
    } else if (item.kind === "message" && monotonic && index > tailStart) {
      entrances.add(key);
    }
  }
  return entrances;
}

/** History window changes mount static rows. Only new arrivals in the same
 * window animate; the visible timeline itself owns all insertion and removal. */
export function useTimelineEntrances(
  items: readonly TimelineItem[], owners: ReadonlyMap<string, string>, range: HistoryRange | null,
) {
  const loaded = range !== null;
  const from = range?.earlier ? range.from : undefined;
  const before = range?.before;
  const [previous, setPrevious] = useState(() => ({ items, loaded, from, before, entering: new Set<string>() }));
  const sameWindow = previous.from === from && previous.before === before;
  if (previous.items === items && previous.loaded === loaded && sameWindow) return previous.entering;
  const entering = loaded && previous.loaded && sameWindow ? enteringTimelineKeys(previous.items, items, owners) : new Set<string>();
  setPrevious({ items, loaded, from, before, entering });
  return entering;
}

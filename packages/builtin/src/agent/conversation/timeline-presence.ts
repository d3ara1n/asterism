import { useCallback, useMemo, useState } from "react";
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
    if (owners.has(key) || item.kind === "conversation-process" || item.kind === "maintenance") {
      entrances.add(key);
    } else if (item.kind === "message" && monotonic && index > tailStart) {
      entrances.add(key);
    }
  }
  return entrances;
}

/** Keep exiting items in reading order until Motion finishes, except across disjoint windows. */
export function retainExitingItems(
  previous: readonly TimelineItem[], target: readonly TimelineItem[],
  owners: ReadonlyMap<string, string>,
): readonly TimelineItem[] {
  const keys = new Set(target.map(timelineKey));
  if (previous.every(item => keys.has(timelineKey(item)))) return target;
  // Disjoint window changes (such as O(1) locate teleports or branch resets) replace the viewport outright with no lingering exits.
  const hadSavedAnchors = previous.some(isSavedAnchor);
  if (hadSavedAnchors && target.length > 0 && !previous.some(item => {
    if (!isSavedAnchor(item)) return false;
    const key = timelineKey(item);
    if (keys.has(key)) return true;
    const owner = owners.get(key);
    return owner !== undefined && keys.has(owner);
  })) {
    return target;
  }
  const positions = new Map(target.map((item, index) => [timelineKey(item), index]));
  const before = new Map<string | null, TimelineItem[]>();
  let next: string | null = null;
  for (let index = previous.length - 1; index >= 0; index--) {
    const item = previous[index]!, key = timelineKey(item);
    if (keys.has(key)) { next = key; continue; }
    // Automatic folding adds a summary row; exiting process items stay above it.
    const owner = owners.get(key);
    const replacement = owner && keys.has(owner) ? owner : null;
    // If a still-visible successor such as an intervening supplemental message comes earlier, process items stay before it, preserving reading order during exit.
    const anchor = replacement && (next === null || positions.get(replacement)! < positions.get(next)!) ? replacement : next;
    const entries = before.get(anchor) ?? [];
    entries.unshift(item);
    before.set(anchor, entries);
  }
  return [...target.flatMap(item => [...(before.get(timelineKey(item)) ?? []), item]), ...(before.get(null) ?? [])];
}

/** Only changes inside the same reading window animate. An open edge remains
 * the same boundary when the first input arrives or the live tail grows. */
export function useTimelinePresence(
  target: readonly TimelineItem[],
  owners: ReadonlyMap<string, string>,
  reducedMotion: boolean,
  range: HistoryRange | null,
) {
  const loaded = range !== null;
  const from = range?.earlier ? range.from : undefined;
  const before = range?.before;
  const present = useMemo(() => new Set(target.map(timelineKey)), [target]);
  const [state, setState] = useState(() => ({ target, items: target, loaded, from, before, entering: new Set<string>() }));
  const sameWindow = state.from === from && state.before === before;
  if (state.target !== target || state.loaded !== loaded || !sameWindow || (reducedMotion && state.items !== target)) {
    const animate = loaded && state.loaded && sameWindow && !reducedMotion;
    setState({ target, loaded, from, before,
      entering: animate ? enteringTimelineKeys(state.target, target, owners) : new Set(),
      items: animate ? retainExitingItems(state.items, target, owners) : target });
  }
  const onExitComplete = useCallback((key: string) => {
    setState(current => current.target.some(item => timelineKey(item) === key) ? current
      : { ...current, items: current.items.filter(item => timelineKey(item) !== key) });
  }, []);
  return { items: state.items, present, entering: state.entering, onExitComplete };
}

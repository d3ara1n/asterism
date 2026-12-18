import { useCallback, useLayoutEffect, useRef, useState } from "react";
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
  pending: ReadonlySet<string> = new Set(),
): Set<string> {
  const previousKeys = new Set(previous.map(timelineKey));
  const targetKeys = new Set(target.map(timelineKey));
  const entrances = new Set([...pending].filter(key => targetKeys.has(key)));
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

/** Exiting items retain valid virtual-list positions until Motion finishes; offscreen items and disjoint window teleports are removed directly. */
export function retainExitingItems(
  previous: readonly TimelineItem[], target: readonly TimelineItem[],
  mounted: ReadonlySet<string>, owners: ReadonlyMap<string, string>,
): TimelineItem[] {
  const keys = new Set(target.map(timelineKey));
  // Disjoint window changes (such as O(1) locate teleports or branch resets) replace the viewport outright with no lingering exits.
  const hadSavedAnchors = previous.some(isSavedAnchor);
  if (hadSavedAnchors && target.length > 0 && !previous.some(item => {
    if (!isSavedAnchor(item)) return false;
    const key = timelineKey(item);
    if (keys.has(key)) return true;
    const owner = owners.get(key);
    return owner !== undefined && keys.has(owner);
  })) {
    return [...target];
  }
  const positions = new Map(target.map((item, index) => [timelineKey(item), index]));
  const before = new Map<string | null, TimelineItem[]>();
  let next: string | null = null;
  for (let index = previous.length - 1; index >= 0; index--) {
    const item = previous[index]!, key = timelineKey(item);
    if (keys.has(key)) { next = key; continue; }
    if (!mounted.has(key)) continue;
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

const noSuppress = Symbol("no-suppress");

/** Coordinates only item presence in the virtual list; AnimatePresence handles animation timing and mid-animation reversal. */
export function useTimelinePresence(
  target: readonly TimelineItem[],
  owners: ReadonlyMap<string, string>,
  reducedMotion: boolean,
  loaded = true,
  source?: unknown,
) {
  const mounted = useRef(new Set<string>());
  const entering = useRef(new Set<string>());
  const suppressAfter = useRef<unknown>(noSuppress);
  const [state, setState] = useState(() => ({ target, items: target, hydrated: loaded }));
  let items = state.items;
  const shouldSuppress = suppressAfter.current !== noSuppress
    && (suppressAfter.current === undefined || (source !== null && source !== undefined && source !== suppressAfter.current));
  if (state.target !== target || state.hydrated !== loaded || (reducedMotion && state.items !== target)) {
    const ready = loaded && state.hydrated;
    entering.current = !ready || reducedMotion || shouldSuppress ? new Set() : enteringTimelineKeys(state.target, target, owners, entering.current);
    items = !ready || reducedMotion || shouldSuppress ? target : retainExitingItems(state.items, target, mounted.current, owners);
    setState({ target, items, hydrated: loaded });
  }
  useLayoutEffect(() => {
    if (suppressAfter.current !== noSuppress
      && (suppressAfter.current === undefined || (source !== null && source !== undefined && source !== suppressAfter.current))) {
      suppressAfter.current = noSuppress;
    }
  }, [source, target]);
  const onMount = useCallback((key: string) => {
    mounted.current.add(key);
    entering.current.delete(key);
    return () => { mounted.current.delete(key); };
  }, []);
  const onExitComplete = useCallback((key: string) => {
    setState(current => current.target.some(item => timelineKey(item) === key) ? current
      : { ...current, items: current.items.filter(item => timelineKey(item) !== key) });
  }, []);
  const skipEntrances = useCallback(() => { entering.current.clear(); }, []);
  const suppressNext = useCallback((afterSource?: unknown) => {
    suppressAfter.current = afterSource;
    entering.current.clear();
  }, []);
  return { items, entering: entering.current, onMount, onExitComplete, skipEntrances, suppressNext };
}

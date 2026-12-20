import { useCallback, useEffect, useLayoutEffect, useRef, useState, type UIEvent } from "react";
import type { VirtualizerHandle } from "virtua";
import { isStartShifted } from "../../shared/record-window";
import { timelineKey, type TimelineItem } from "./timeline";

// scrollTop can be fractional while scrollHeight and clientHeight are rounded.
const atBottom = (element: HTMLElement) => element.scrollHeight - element.scrollTop - element.clientHeight <= 1;

interface ReadingAnchor {
  key: string;
  index: number;
  offset: number;
  focus?: boolean;
}

/** Only a structural move inside the list needs a new scroll destination. Virtua
 * already compensates for changed measurements and shifts at the start of the list. */
export function relocateAnchor(saved: ReadingAnchor, before: readonly TimelineItem[], content: readonly TimelineItem[],
  processOwners: ReadonlyMap<string, string>) {
  const item = content[saved.index];
  if (item && timelineKey(item) === saved.key) return { anchor: saved, scroll: false };
  const index = content.findIndex(item => timelineKey(item) === saved.key);
  if (index >= 0) return { anchor: { ...saved, index }, scroll: !isStartShifted(before, content, timelineKey) };
  // A process that folded while being read is represented by its summary.
  const owner = processOwners.get(saved.key);
  const summary = owner ? content.findIndex(item => timelineKey(item) === owner) : -1;
  if (summary < 0) return { anchor: null, scroll: false };
  return { anchor: { key: timelineKey(content[summary]!), index: summary, offset: 0 }, scroll: true };
}

/** A shorter document can clamp scrollTop to its new end. Only a gesture toward
 * the actual tip resumes following, not a clamp when generation finishes. */
export function followsGesture(following: boolean, previousTop: number, top: number, atTip: boolean): boolean {
  return atTip && (following || top > previousTop);
}

/** Follow state belongs to the scroll area, independent of the execution lifecycle. */
export function useOutputFollow(
  content: readonly TimelineItem[],
  processOwners: ReadonlyMap<string, string>,
  onUserGesture: () => void,
  startMargin: number,
  hasLater = false,
) {
  const [following, setFollowing] = useState(true);
  // Scroll and resize callbacks can run before React commits the button's visibility.
  const follow = useRef(true);
  const updateFollow = useCallback((next: boolean) => {
    follow.current = next;
    setFollowing(next);
  }, []);
  const gestureTop = useRef<number | null>(null);
  const anchor = useRef<ReadingAnchor | null>(null);
  const previous = useRef(content);
  const previousMargin = useRef(startMargin);
  const area = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const list = useRef<VirtualizerHandle>(null);
  const toBottom = useCallback(() => {
    const element = scroll.current;
    if (element && !atBottom(element)) element.scrollTop = element.scrollHeight;
  }, []);
  const isFollowing = useCallback(() => follow.current && !hasLater, [hasLater]);
  const onResize = useCallback(() => {
    if (isFollowing()) toBottom();
  }, [isFollowing, toBottom]);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = content;
    const marginDelta = startMargin - previousMargin.current;
    previousMargin.current = startMargin;
    if (isFollowing()) {
      if (before.length !== content.length || marginDelta) toBottom();
      return;
    }
    if (!anchor.current) return;
    const next = relocateAnchor(anchor.current, before, content, processOwners);
    anchor.current = next.anchor;
    if (next.scroll && next.anchor && gestureTop.current === null) {
      list.current?.scrollToIndex(next.anchor.index, { align: "start", offset: -next.anchor.offset });
    } else if (next.anchor && marginDelta && scroll.current) {
      // The history header is outside Virtua's measured items. Its startMargin
      // changes list coordinates but doesn't move the viewport with the content.
      scroll.current.scrollTop += marginDelta;
      if (gestureTop.current !== null) gestureTop.current = scroll.current.scrollTop;
    }
  }, [content, processOwners, startMargin, isFollowing, toBottom]);
  const onProcessMount = useCallback((key: string, button: HTMLButtonElement) => {
    const saved = anchor.current;
    if (saved?.key !== key || !saved.focus) return;
    button.focus({ preventScroll: true });
    if (document.activeElement === button) saved.focus = false;
  }, []);
  // Root capture includes Radix scrollbar drags before their handlers move the viewport, and precedes the card's native wheel handling.
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const start = () => { gestureTop.current = scroll.current?.scrollTop ?? null; onUserGesture(); };
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const name of events) element.addEventListener(name, start, { passive: true, capture: true });
    return () => { for (const name of events) element.removeEventListener(name, start, true); };
  }, [onUserGesture]);
  const isGesturing = useCallback(() => gestureTop.current !== null, []);
  const onScrollEnd = useCallback(() => { gestureTop.current = null; }, []);
  const latest = useCallback(() => {
    updateFollow(true);
    gestureTop.current = null;
    anchor.current = null;
    toBottom();
  }, [updateFollow, toBottom]);
  /** Detach before an explicit navigation or window teleport. */
  const prepareTeleport = useCallback(() => {
    updateFollow(false);
    gestureTop.current = null;
    anchor.current = null;
  }, [updateFollow]);
  const jumpTo = useCallback((index: number, inset = 0) => {
    prepareTeleport();
    if (content[index]) anchor.current = { key: timelineKey(content[index]), index, offset: inset };
    list.current?.scrollToIndex(index, { align: "start", offset: -inset });
  }, [content, prepareTeleport]);
  /** Keep the process summary at the same viewport position across expansion and collapse. */
  const preserveItem = useCallback((key: string) => {
    const index = content.findIndex(item => timelineKey(item) === key);
    const virtualizer = list.current;
    if (index < 0 || !virtualizer) return;
    prepareTeleport();
    anchor.current = { key, index, offset: startMargin + virtualizer.getItemOffset(index) - (scroll.current?.scrollTop ?? virtualizer.scrollOffset), focus: true };
  }, [content, startMargin, prepareTeleport]);
  const onScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    if (gestureTop.current === null) return;
    const offset = event.currentTarget.scrollTop;
    updateFollow(followsGesture(follow.current, gestureTop.current, offset, atBottom(event.currentTarget) && !hasLater));
    gestureTop.current = offset;
    const virtualizer = list.current;
    if (follow.current) anchor.current = null;
    else if (virtualizer) {
      // The DOM scroll event can precede Virtua's update. findItemIndex subtracts
      // startMargin, while getItemOffset is list-local.
      const index = virtualizer.findItemIndex(offset);
      const item = content[index];
      if (item) anchor.current = { key: timelineKey(item), index, offset: startMargin + virtualizer.getItemOffset(index) - offset };
    }
  }, [content, startMargin, hasLater, updateFollow]);
  return {
    area, scroll, list, showLatest: !following || hasLater, onProcessMount,
    isFollowing, isGesturing, onResize, onScrollEnd, latest, prepareTeleport, jumpTo, preserveItem, onScroll,
  };
}

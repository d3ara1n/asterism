import { useCallback, useEffect, useLayoutEffect, useRef, useState, type UIEvent } from "react";
import type { VirtualizerHandle } from "virtua";
import { timelineKey, type TimelineItem } from "./timeline";

export const followThreshold = 80;
const distanceFromBottom = (element: HTMLElement) => element.scrollHeight - element.scrollTop - element.clientHeight;

/**
 * Follow state is local to the scroll area; successful business acceptance explicitly returns to the latest output.
 * The virtual list compensates for scroll position after measuring items; only scrolling caused by user gestures changes follow state.
 */
export function useOutputFollow(
  content: readonly TimelineItem[],
  processOwners: ReadonlyMap<string, string>,
  onUserGesture: () => void,
  startMargin: number,
  hasLater = false,
) {
  const follow = useRef(true);
  const gesture = useRef(false);
  const anchor = useRef<{ key: string; offset: number; focus?: boolean } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const list = useRef<VirtualizerHandle>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const toBottom = useCallback(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, []);
  const restore = useCallback(() => {
    if (follow.current && !hasLater) { toBottom(); return; }
    const saved = anchor.current;
    const virtualizer = list.current;
    if (!saved || !virtualizer || gesture.current) return;
    let index = content.findIndex(item => timelineKey(item) === saved.key);
    // When the process currently being read is automatically collapsed, navigate to its summary row.
    if (index < 0) {
      const owner = processOwners.get(saved.key);
      index = content.findIndex(item => timelineKey(item) === owner);
      if (index < 0) return;
      saved.key = timelineKey(content[index]!);
      saved.offset = 0;
    }
    virtualizer.scrollToIndex(index, { align: "start", offset: -saved.offset });
  }, [content, processOwners, toBottom, startMargin, hasLater]);
  const onProcessMount = useCallback((key: string, button: HTMLButtonElement) => {
    const saved = anchor.current;
    if (saved?.key !== key || !saved.focus) return;
    button.focus({ preventScroll: true });
    if (document.activeElement === button) saved.focus = false;
  }, []);
  useLayoutEffect(restore, [restore]);
  // Root capture includes Radix scrollbar drags before their handlers move the viewport, and precedes the card's native wheel handling.
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const start = () => { gesture.current = true; anchor.current = null; onUserGesture(); };
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const name of events) element.addEventListener(name, start, { passive: true, capture: true });
    return () => { for (const name of events) element.removeEventListener(name, start, true); };
  }, [onUserGesture]);
  const isFollowing = useCallback(() => follow.current && !hasLater, [hasLater]);
  const isGesturing = useCallback(() => gesture.current, []);
  /** After a scroll ends, the next scroll must again originate from a user gesture to change follow state. */
  const onScrollEnd = useCallback(() => { gesture.current = false; }, []);
  const latest = useCallback(() => {
    follow.current = true; setAwayFromBottom(false);
    anchor.current = null;
    toBottom();
  }, [toBottom]);
  /** Detaches follow mode and clears any prior scroll anchor before an O(1) window teleport. */
  const prepareTeleport = useCallback(() => {
    follow.current = false;
    gesture.current = false;
    anchor.current = null;
    setAwayFromBottom(true);
  }, []);
  /** Navigates by item index without requiring that item to be mounted; `inset` keeps the item that far below the viewport top. */
  const jumpTo = useCallback((index: number, inset = 0) => {
    follow.current = false;
    gesture.current = false;
    anchor.current = content[index] ? { key: timelineKey(content[index]), offset: inset } : null;
    list.current?.scrollToIndex(index, { align: "start", offset: -inset });
  }, [content]);
  /** Remembers the trailing summary's position before expansion or collapse; the virtual list compensates for insertion, removal, and later measurement of items above it. */
  const preserveItem = useCallback((key: string) => {
    const index = content.findIndex(item => timelineKey(item) === key);
    const virtualizer = list.current;
    if (index < 0 || !virtualizer) return;
    follow.current = false;
    gesture.current = false;
    anchor.current = { key, offset: startMargin + virtualizer.getItemOffset(index) - (scroll.current?.scrollTop ?? virtualizer.scrollOffset), focus: true };
  }, [content, startMargin]);
  const onScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    const away = distanceFromBottom(event.currentTarget) >= followThreshold;
    // Returning to the real tip restores following; historical slices (hasLater) never auto-follow to their temporary end.
    if (gesture.current || !anchor.current) {
      if (!away && !hasLater) { follow.current = true; anchor.current = null; }
      else if (gesture.current) {
        follow.current = false;
        const virtualizer = list.current;
        if (virtualizer) {
          // The outer React scroll listener may run before the virtual list updates; read the current DOM position directly.
          const offset = event.currentTarget.scrollTop;
          // virtua subtracts startMargin in findItemIndex, while getItemOffset remains list-local.
          const index = virtualizer.findItemIndex(offset);
          const item = content[index];
          if (item) anchor.current = { key: timelineKey(item), offset: startMargin + virtualizer.getItemOffset(index) - offset };
        }
      }
    }
    setAwayFromBottom(away && !follow.current);
  }, [content, startMargin, hasLater]);
  return {
    area, scroll, list, awayFromBottom: awayFromBottom || hasLater, onProcessMount,
    isFollowing, isGesturing,
    /** After measurement, continues following output or preserves the user-selected item's position in the viewport. */
    onResize: restore,
    onScrollEnd, latest, prepareTeleport, jumpTo, preserveItem, onScroll,
  };
}

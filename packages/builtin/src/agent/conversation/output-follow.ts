import { useCallback, useRef, useState } from "react";

// scrollTop can be fractional while scrollHeight and clientHeight are rounded.
export function atBottom({ scrollTop, scrollHeight, clientHeight }: Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">) {
  return scrollHeight - clientHeight - scrollTop <= 1;
}

/** Compare actual scroll positions, not input events. A document shrinking under a
 * reader can move the viewport up to the new end, but cannot mean 'follow again'. */
export function followsOutput(following: boolean, previousTop: number, top: number, atTip: boolean) {
  if (top < previousTop && !atTip) return false;
  if (top > previousTop && atTip) return true;
  return following;
}

/** The button describes the document. Following only controls what to do when it grows. */
export function useOutputFollow(hasLater: boolean) {
  const scroll = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const follow = useRef(true);
  const lastTop = useRef(0);
  const destination = useRef<number | null>(null);
  const isFollowing = useCallback(() => follow.current && !hasLater, [hasLater]);

  const measure = useCallback((viewport: HTMLElement) => {
    setAway(!atBottom(viewport));
    lastTop.current = viewport.scrollTop;
  }, []);

  // A layout correction is not reader movement. Record its result before the scroll event.
  const position = useCallback((top: number, smooth = false) => {
    const viewport = scroll.current;
    if (!viewport) return;
    const end = viewport.scrollHeight - viewport.clientHeight;
    const goal = Math.max(0, Math.min(top, end));
    const animate = smooth && Math.abs(goal - viewport.scrollTop) > 1;
    destination.current = animate ? goal : null;
    viewport.scrollTo({ top: goal, behavior: animate ? "smooth" : "instant" });
    measure(viewport);
  }, [measure]);

  const pause = useCallback(() => {
    follow.current = false;
    destination.current = null;
  }, []);
  const latest = useCallback((smooth = false) => {
    follow.current = true;
    if (scroll.current) position(scroll.current.scrollHeight, smooth);
  }, [position]);
  const jumpTo = useCallback((row: HTMLElement, inset: number, smooth: boolean) => {
    pause();
    position(row.offsetTop - inset, smooth);
  }, [pause, position]);

  const onResize = useCallback(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    if (destination.current === null && isFollowing() && !atBottom(viewport)) position(viewport.scrollHeight);
    else setAway(!atBottom(viewport));
  }, [isFollowing, position]);
  const onScroll = useCallback(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    if (destination.current === null) {
      follow.current = followsOutput(isFollowing(), lastTop.current, viewport.scrollTop, !hasLater && atBottom(viewport));
    }
    measure(viewport);
  }, [hasLater, isFollowing, measure]);
  const onScrollEnd = useCallback(() => {
    const goal = destination.current;
    const viewport = scroll.current;
    if (!viewport) return;
    if (goal === null) return onScroll();
    destination.current = null;
    // Native smooth scrolling can be interrupted by the reader. Only a completed
    // return should catch up to output that arrived during the animation.
    if (Math.abs(viewport.scrollTop - goal) > 1) follow.current = !hasLater && atBottom(viewport);
    if (isFollowing()) latest();
    else measure(viewport);
  }, [hasLater, isFollowing, latest, measure, onScroll]);

  return { scroll, showLatest: hasLater || away, isFollowing, latest, pause, jumpTo, position, onResize, onScroll, onScrollEnd };
}

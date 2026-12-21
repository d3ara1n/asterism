import { useCallback, useRef, useState } from "react";

interface Reading { top: number; end: number }
type Viewport = Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">;

function reading(viewport: Viewport): Reading {
  return { top: viewport.scrollTop, end: viewport.scrollHeight - viewport.clientHeight };
}

// scrollTop can be fractional while scrollHeight and clientHeight are rounded.
function atEnd({ top, end }: Reading) { return end - top <= 1; }
export function atBottom(viewport: Viewport) { return atEnd(reading(viewport)); }

/** A browser clamp or anchor adjustment may deliver scroll before ResizeObserver,
 * even after another reflow. Only compare positions in the same scroll range. */
export function followsOutput(following: boolean, previous: Reading, current: Reading, hasLater: boolean) {
  if (hasLater) return false;
  if (previous.end !== current.end) return following;
  const atTip = atEnd(current);
  if (current.top < previous.top && !atTip) return false;
  if (current.top > previous.top && atTip) return true;
  return following;
}

/** The button describes the document. Following only controls what to do when it grows. */
export function useOutputFollow(hasLater: boolean) {
  const scroll = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const follow = useRef(true);
  const last = useRef({ top: 0, end: 0 });
  const destination = useRef<number | null>(null);
  const isFollowing = useCallback(() => follow.current && !hasLater, [hasLater]);

  const measure = useCallback((current: Reading) => {
    setAway(!atEnd(current));
    last.current = current;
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
    measure(reading(viewport));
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

  // Structural edits call this before paint; ResizeObserver covers ordinary reflow.
  const onLayout = useCallback((anchor?: number) => {
    const viewport = scroll.current;
    if (!viewport) return;
    const current = reading(viewport);
    const goal = isFollowing() ? current.end : anchor;
    if (destination.current === null && goal !== undefined && Math.abs(current.top - goal) > 1) position(goal);
    else measure(current);
  }, [isFollowing, position, measure]);
  const onScroll = useCallback(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    const current = reading(viewport);
    if (destination.current === null) follow.current = followsOutput(follow.current, last.current, current, hasLater);
    measure(current);
  }, [hasLater, measure]);
  const onScrollEnd = useCallback(() => {
    const goal = destination.current;
    const viewport = scroll.current;
    if (!viewport) return;
    if (goal === null) return;
    destination.current = null;
    // Native smooth scrolling can be interrupted by the reader. Only a completed
    // return should catch up to output that arrived during the animation.
    if (Math.abs(viewport.scrollTop - goal) > 1) follow.current = !hasLater && atBottom(viewport);
    if (isFollowing()) latest();
    else measure(reading(viewport));
  }, [hasLater, isFollowing, latest, measure]);

  return { scroll, showLatest: hasLater || away, isFollowing, latest, pause, jumpTo, onLayout, onScroll, onScrollEnd };
}

import { animate } from "motion/react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { conversationTransition } from "./motion";

export interface Reading { top: number; end: number }
type Viewport = Pick<HTMLElement, "scrollTop" | "scrollHeight" | "clientHeight">;

export function reading(viewport: Viewport): Reading {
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
  const jump = useRef<ReturnType<typeof animate> | null>(null);
  const isJumping = useCallback(() => jump.current !== null, []);
  const stopJump = useCallback(() => {
    jump.current?.stop();
    jump.current = null;
  }, []);
  useLayoutEffect(() => stopJump, [stopJump]);
  const isFollowing = useCallback(() => follow.current && !hasLater, [hasLater]);

  const measure = useCallback((current: Reading) => {
    setAway(!atEnd(current));
    last.current = current;
  }, []);

  // Record the applied (possibly rounded or clamped) position before its scroll
  // event so neither an animation frame nor a layout correction counts as input.
  const position = useCallback((viewport: HTMLElement, top: number) => {
    viewport.scrollTop = top;
    measure(reading(viewport));
  }, [measure]);

  const navigate = useCallback((target: (viewport: HTMLElement) => number, smooth: boolean) => {
    stopJump();
    const viewport = scroll.current;
    if (!viewport) return;
    const start = viewport.scrollTop;
    const goal = () => Math.max(0, Math.min(target(viewport), viewport.scrollHeight - viewport.clientHeight));
    const end = goal();
    if (!smooth || Math.abs(end - start) <= 1) return position(viewport, end);
    // Both a turn and the live tip can move during the jump.
    jump.current = animate(0, 1, {
      ...conversationTransition,
      onUpdate: progress => position(viewport, start + (goal() - start) * progress),
      onComplete: () => { jump.current = null; },
    });
  }, [position, stopJump]);

  const pause = useCallback(() => {
    follow.current = false;
    stopJump();
  }, [stopJump]);
  const latest = useCallback((smooth = false) => {
    follow.current = true;
    navigate(viewport => viewport.scrollHeight, smooth);
  }, [navigate]);
  const jumpTo = useCallback((row: HTMLElement, inset: number, smooth: boolean) => {
    follow.current = false;
    navigate(() => row.offsetTop - inset, smooth);
  }, [navigate]);

  // Structural edits call this before paint; ResizeObserver covers ordinary reflow.
  const onLayout = useCallback((anchor?: number) => {
    const viewport = scroll.current;
    if (!viewport) return;
    const current = reading(viewport);
    const goal = isFollowing() ? current.end : anchor;
    if (!jump.current && goal !== undefined && Math.abs(current.top - goal) > 1) position(viewport, goal);
    else measure(current);
    // The browser may have clamped or rounded the requested position.
    return last.current;
  }, [isFollowing, position, measure]);
  const onScroll = useCallback(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    const current = reading(viewport);
    if (jump.current && current.top !== last.current.top && current.end === last.current.end) {
      stopJump();
      follow.current = !hasLater && atEnd(current);
    } else {
      follow.current = followsOutput(follow.current, last.current, current, hasLater);
    }
    measure(current);
    return current;
  }, [hasLater, measure, stopJump]);

  return { scroll, showLatest: hasLater || away, isFollowing, latest, pause, jumpTo, onLayout, onScroll, isJumping };
}

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useReducedMotion } from "./markdown/reduced-motion";
import { cn } from "./utils";

export interface RevealHeightProps {
  /**
   * Explicit pixel height for externally measured content (such as an iframe).
   * Omit to measure child DOM height automatically on `transitionKey` changes.
   */
  height?: number | null;
  /**
   * For DOM-measured replacement blocks (such as Mermaid diagrams), animate height
   * only when this key changes (e.g. `"source"` -> `"diagram"`), avoiding sluggish
   * transitions during streaming or window resizes.
   */
  transitionKey?: string | number | boolean;
  /** Whether height transitions are enabled; keep false during streaming or initial cached remounts. */
  animate?: boolean;
  className?: string;
  children: ReactNode;
}

const HEIGHT_TRANSITION = "height var(--motion-fast) var(--ease-out)";
const FALLBACK_SETTLE_MS = 280;

/**
 * Smooth single-step height transition container for asynchronous replacement blocks
 * (such as rendered diagrams and inline widgets). Honors reduced motion and keeps
 * cached history remounts static.
 */
export function RevealHeight({ height, transitionKey, animate = true, className, children }: RevealHeightProps) {
  const reducedMotion = useReducedMotion();
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const lastHeightRef = useRef<number | null>(null);
  const prevKeyRef = useRef(transitionKey);
  const settleTimerRef = useRef<number | undefined>(undefined);
  const explicitMode = height !== undefined && height !== null;

  // Keep the latest measured child height updated in DOM-measured mode so the next
  // transitionKey switch starts from the exact height currently on screen.
  useEffect(() => {
    if (explicitMode) return;
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === "undefined") return;
    const record = () => {
      const next = Math.ceil(inner.getBoundingClientRect().height);
      if (next > 0) lastHeightRef.current = next;
    };
    record();
    const observer = new ResizeObserver(record);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [explicitMode]);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer) return;

    const clearPending = () => {
      if (settleTimerRef.current !== undefined) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = undefined;
      }
    };

    if (explicitMode) {
      clearPending();
      return clearPending;
    }

    if (!inner) return clearPending;
    const nextHeight = Math.ceil(inner.getBoundingClientRect().height);
    const keyChanged = prevKeyRef.current !== transitionKey;
    prevKeyRef.current = transitionKey;

    if (!keyChanged) {
      if (nextHeight > 0) lastHeightRef.current = nextHeight;
      return clearPending;
    }

    // If interrupting an active height transition, start from the outer container's current visual height.
    const visualHeight = outer.style.height ? Math.ceil(outer.getBoundingClientRect().height) : null;
    const fromHeight = visualHeight !== null && visualHeight > 0 ? visualHeight : lastHeightRef.current;
    if (nextHeight > 0) lastHeightRef.current = nextHeight;

    if (!animate || reducedMotion || fromHeight === null || fromHeight <= 0 || nextHeight <= 0 || Math.abs(nextHeight - fromHeight) <= 1) {
      clearPending();
      outer.style.height = "";
      outer.style.transition = "";
      return clearPending;
    }

    clearPending();
    outer.style.transition = "none";
    outer.style.height = `${fromHeight}px`;
    // Commit the starting height before applying the target height transition.
    void outer.offsetHeight;
    outer.style.transition = HEIGHT_TRANSITION;
    outer.style.height = `${nextHeight}px`;

    const finish = () => {
      clearPending();
      outer.removeEventListener("transitionend", onEnd);
      outer.style.height = "";
      outer.style.transition = "";
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.target === outer && event.propertyName === "height") finish();
    };
    outer.addEventListener("transitionend", onEnd);
    settleTimerRef.current = window.setTimeout(finish, FALLBACK_SETTLE_MS);

    return () => {
      clearPending();
      outer.removeEventListener("transitionend", onEnd);
    };
  }, [explicitMode, transitionKey, animate, reducedMotion]);

  if (explicitMode) {
    return <div
      ref={outerRef}
      className={cn("relative min-w-0 overflow-clip", className)}
      style={{
        height,
        transition: animate && !reducedMotion ? HEIGHT_TRANSITION : "none",
      }}
    >
      {children}
    </div>;
  }

  return <div ref={outerRef} className={cn("relative min-w-0 overflow-clip", className)}>
    <div ref={innerRef} className="min-w-0">{children}</div>
  </div>;
}

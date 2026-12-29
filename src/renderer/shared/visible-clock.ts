import { useCallback, useMemo, useSyncExternalStore } from "react";

// The initial workspace snapshot arrives before the workbench or any plugin view mounts.
let hostTimeOrigin: number;

export function calibrateHostClock(hostTime: number): void {
  hostTimeOrigin = hostTime - performance.now();
}

/** Convert a renderer monotonic reading to approximate host epoch milliseconds. */
export function hostTimeAt(at = performance.now()): number {
  return Math.floor(hostTimeOrigin + at);
}

interface SharedClock {
  now: number;
  timer: ReturnType<typeof setInterval> | undefined;
  readonly listeners: Set<() => void>;
  onVisibility: (() => void) | null;
}

const clocks = new Map<number, SharedClock>();
const noop = () => {};

function subscribeClock(intervalMs: number, listener: () => void): () => void {
  let entry = clocks.get(intervalMs);
  if (!entry) {
    entry = { now: hostTimeAt(), timer: undefined, listeners: new Set(), onVisibility: null };
    clocks.set(intervalMs, entry);
  }
  const clock = entry;
  const emit = () => {
    clock.now = hostTimeAt();
    for (const notify of clock.listeners) notify();
  };
  const sync = () => {
    clearInterval(clock.timer);
    clock.timer = undefined;
    if (!clock.listeners.size) return;
    if (typeof document === "undefined" || document.visibilityState === "visible") {
      clock.timer = setInterval(emit, intervalMs);
    }
  };
  if (!clock.listeners.size) {
    if (typeof document !== "undefined") {
      clock.onVisibility = () => {
        if (document.visibilityState === "visible") emit();
        sync();
      };
      document.addEventListener("visibilitychange", clock.onVisibility);
    }
  }
  clock.listeners.add(listener);
  if (!clock.timer) sync();
  return () => {
    clock.listeners.delete(listener);
    if (clock.listeners.size) return;
    clearInterval(clock.timer);
    clock.timer = undefined;
    if (clock.onVisibility && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", clock.onVisibility);
      clock.onVisibility = null;
    }
    clocks.delete(intervalMs);
  };
}

/** Shared clock per interval that ticks only while subscribers exist and the document is visible. */
export function useVisibleClock(intervalMs: number, active = true): number {
  const subscribe = useCallback((listener: () => void) => (
    active ? subscribeClock(intervalMs, listener) : noop
  ), [intervalMs, active]);
  const getSnapshot = useMemo(() => {
    const initial = hostTimeAt();
    return () => active ? (clocks.get(intervalMs)?.now ?? initial) : initial;
  }, [intervalMs, active]);
  return useSyncExternalStore(subscribe, getSnapshot);
}

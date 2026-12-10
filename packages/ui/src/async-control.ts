import { useCallback, useEffect, useRef, useState } from "react";

/** Shared asynchronous control timing tokens (milliseconds). Kept in sync with --motion-busy-* / --motion-success-hold in styles.css. */
export const controlMotion = {
  /** Wait before showing a loading indicator so fast local operations stay still. */
  busyDelay: 150,
  /** Hold a visible loading indicator for at least this long once shown to avoid single-frame flashes. */
  busyMinDuration: 300,
  /** Hold brief completion feedback (such as a drawn check on Save) before returning to idle. */
  successDuration: 1000,
} as const;

export interface ControlTiming {
  busyDelay: number;
  busyMinDuration: number;
  successDuration: number;
}

export type ControlPhase = "idle" | "loading" | "success" | "error";
export type ControlOutcome = "idle" | "success" | "error";

export interface DelayedControlState {
  busy: boolean;
  phase: ControlPhase;
  loadingSince: number | null;
  deferredOutcome: ControlOutcome | null;
}

export type DelayedControlEvent =
  | { type: "busy.start" }
  | { type: "busy.end"; outcome: ControlOutcome }
  | { type: "timer" }
  | { type: "reset" };

export interface DelayedControlTransition {
  state: DelayedControlState;
  nextTimerMs: number | null;
}

export const initialDelayedControlState: DelayedControlState = {
  busy: false,
  phase: "idle",
  loadingSince: null,
  deferredOutcome: null,
};

function resolveTiming(overrides?: Partial<ControlTiming>): ControlTiming {
  return {
    busyDelay: overrides?.busyDelay ?? controlMotion.busyDelay,
    busyMinDuration: overrides?.busyMinDuration ?? controlMotion.busyMinDuration,
    successDuration: overrides?.successDuration ?? controlMotion.successDuration,
  };
}

function outcomeTimer(outcome: ControlOutcome, timing: ControlTiming): number | null {
  return outcome === "idle" ? null : timing.successDuration;
}

/**
 * Pure transition function for delayed busy and brief outcome feedback:
 * - Fast operations that settle before busyDelay never enter "loading".
 * - Once "loading" appears, it stays visible for at least busyMinDuration.
 * - Restarting while holding "loading" stays in "loading" without flashing idle.
 * - Starting a new operation or resetting interrupts any held success/error phase.
 */
export function reduceDelayedControl(
  state: DelayedControlState,
  event: DelayedControlEvent,
  now: number,
  timing: ControlTiming = controlMotion,
): DelayedControlTransition {
  switch (event.type) {
    case "busy.start": {
      if (state.busy) return { state, nextTimerMs: null };
      if (state.phase === "loading") {
        return {
          state: { busy: true, phase: "loading", loadingSince: now, deferredOutcome: null },
          nextTimerMs: null,
        };
      }
      if (timing.busyDelay <= 0) {
        return {
          state: { busy: true, phase: "loading", loadingSince: now, deferredOutcome: null },
          nextTimerMs: null,
        };
      }
      return {
        state: { busy: true, phase: "idle", loadingSince: null, deferredOutcome: null },
        nextTimerMs: timing.busyDelay,
      };
    }

    case "busy.end": {
      if (!state.busy) return { state, nextTimerMs: null };
      if (state.phase !== "loading") {
        return {
          state: { busy: false, phase: event.outcome, loadingSince: null, deferredOutcome: null },
          nextTimerMs: outcomeTimer(event.outcome, timing),
        };
      }
      const elapsed = state.loadingSince !== null ? Math.max(0, now - state.loadingSince) : timing.busyMinDuration;
      const remaining = timing.busyMinDuration - elapsed;
      if (remaining > 0) {
        return {
          state: { busy: false, phase: "loading", loadingSince: state.loadingSince, deferredOutcome: event.outcome },
          nextTimerMs: remaining,
        };
      }
      return {
        state: { busy: false, phase: event.outcome, loadingSince: null, deferredOutcome: null },
        nextTimerMs: outcomeTimer(event.outcome, timing),
      };
    }

    case "timer": {
      if (state.busy && state.phase !== "loading") {
        return {
          state: { busy: true, phase: "loading", loadingSince: now, deferredOutcome: null },
          nextTimerMs: null,
        };
      }
      if (!state.busy && state.phase === "loading" && state.deferredOutcome !== null) {
        const outcome = state.deferredOutcome;
        return {
          state: { busy: false, phase: outcome, loadingSince: null, deferredOutcome: null },
          nextTimerMs: outcomeTimer(outcome, timing),
        };
      }
      if (!state.busy && (state.phase === "success" || state.phase === "error")) {
        return {
          state: { busy: false, phase: "idle", loadingSince: null, deferredOutcome: null },
          nextTimerMs: null,
        };
      }
      return { state, nextTimerMs: null };
    }

    case "reset": {
      if (state.busy || state.phase === "idle" || state.phase === "loading") {
        return { state, nextTimerMs: null };
      }
      return {
        state: { busy: false, phase: "idle", loadingSince: null, deferredOutcome: null },
        nextTimerMs: null,
      };
    }
  }
}

/**
 * Tracks delayed loading and optional outcome feedback for a single control.
 * Fast operations settle directly from idle to their outcome without flashing a spinner.
 */
export function useDelayedControlPhase(options: {
  busy: boolean;
  outcome?: ControlOutcome;
  /** When true, immediately returns any held success/error phase to idle (for example, when a form becomes dirty again). */
  interrupt?: boolean;
  timing?: Partial<ControlTiming>;
}): ControlPhase {
  const { busy, outcome = "idle", interrupt = false } = options;
  const busyDelay = options.timing?.busyDelay ?? controlMotion.busyDelay;
  const busyMinDuration = options.timing?.busyMinDuration ?? controlMotion.busyMinDuration;
  const successDuration = options.timing?.successDuration ?? controlMotion.successDuration;

  const stateRef = useRef<DelayedControlState>(initialDelayedControlState);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousBusyRef = useRef(false);
  const [phase, setPhase] = useState<ControlPhase>("idle");

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dispatch = useCallback((event: DelayedControlEvent) => {
    const timing = resolveTiming({ busyDelay, busyMinDuration, successDuration });
    const result = reduceDelayedControl(stateRef.current, event, Date.now(), timing);
    if (result.state === stateRef.current && result.nextTimerMs === null) return;
    stateRef.current = result.state;
    setPhase(current => current === result.state.phase ? current : result.state.phase);
    clearTimer();
    if (result.nextTimerMs !== null) {
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        dispatch({ type: "timer" });
      }, result.nextTimerMs);
    }
  }, [busyDelay, busyMinDuration, successDuration, clearTimer]);

  useEffect(() => {
    if (busy && !previousBusyRef.current) {
      dispatch({ type: "busy.start" });
    } else if (!busy && previousBusyRef.current) {
      dispatch({ type: "busy.end", outcome });
    }
    previousBusyRef.current = busy;
  }, [busy, outcome, dispatch]);

  useEffect(() => {
    if (interrupt) dispatch({ type: "reset" });
  }, [interrupt, dispatch]);

  useEffect(() => () => {
    clearTimer();
    stateRef.current = initialDelayedControlState;
    previousBusyRef.current = false;
  }, [clearTimer]);

  return phase;
}

/** Delays showing a loading indicator and holds it for a minimum time once visible. */
export function useDelayedBusy(busy: boolean, timing?: Partial<Pick<ControlTiming, "busyDelay" | "busyMinDuration">>): boolean {
  return useDelayedControlPhase({ busy, outcome: "idle", timing }) === "loading";
}

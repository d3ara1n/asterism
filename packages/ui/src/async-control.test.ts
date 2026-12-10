import { describe, expect, it } from "vitest";
import {
  controlMotion,
  initialDelayedControlState,
  reduceDelayedControl,
  type DelayedControlState,
} from "./async-control";

describe("reduceDelayedControl", () => {
  it("skips loading completely when an operation finishes before busyDelay", () => {
    const started = reduceDelayedControl(initialDelayedControlState, { type: "busy.start" }, 100);
    expect(started.state.phase).toBe("idle");
    expect(started.nextTimerMs).toBe(controlMotion.busyDelay);

    const ended = reduceDelayedControl(started.state, { type: "busy.end", outcome: "idle" }, 140);
    expect(ended.state.phase).toBe("idle");
    expect(ended.state.busy).toBe(false);
    expect(ended.nextTimerMs).toBeNull();
  });

  it("transitions directly from idle to success on fast operations and resets after successDuration", () => {
    const started = reduceDelayedControl(initialDelayedControlState, { type: "busy.start" }, 0);
    const ended = reduceDelayedControl(started.state, { type: "busy.end", outcome: "success" }, 30);
    expect(ended.state.phase).toBe("success");
    expect(ended.nextTimerMs).toBe(controlMotion.successDuration);

    const settled = reduceDelayedControl(ended.state, { type: "timer" }, 30 + controlMotion.successDuration);
    expect(settled.state.phase).toBe("idle");
    expect(settled.nextTimerMs).toBeNull();
  });

  it("holds loading for busyMinDuration once shown, then delivers deferred outcome", () => {
    const started = reduceDelayedControl(initialDelayedControlState, { type: "busy.start" }, 0);
    const shown = reduceDelayedControl(started.state, { type: "timer" }, 150);
    expect(shown.state.phase).toBe("loading");
    expect(shown.state.loadingSince).toBe(150);
    expect(shown.nextTimerMs).toBeNull();

    // Finishes 80ms after loading appeared; 220ms remain in busyMinDuration (300ms).
    const ended = reduceDelayedControl(shown.state, { type: "busy.end", outcome: "success" }, 230);
    expect(ended.state.phase).toBe("loading");
    expect(ended.state.busy).toBe(false);
    expect(ended.state.deferredOutcome).toBe("success");
    expect(ended.nextTimerMs).toBe(220);

    const delivered = reduceDelayedControl(ended.state, { type: "timer" }, 450);
    expect(delivered.state.phase).toBe("success");
    expect(delivered.state.deferredOutcome).toBeNull();
    expect(delivered.nextTimerMs).toBe(controlMotion.successDuration);
  });

  it("leaves loading immediately when operation already exceeded busyMinDuration", () => {
    const started = reduceDelayedControl(initialDelayedControlState, { type: "busy.start" }, 0);
    const shown = reduceDelayedControl(started.state, { type: "timer" }, 150);
    const ended = reduceDelayedControl(shown.state, { type: "busy.end", outcome: "idle" }, 500);
    expect(ended.state.phase).toBe("idle");
    expect(ended.nextTimerMs).toBeNull();
  });

  it("keeps loading seamlessly if restarted during the minimum-display hold", () => {
    const holding: DelayedControlState = {
      busy: false,
      phase: "loading",
      loadingSince: 150,
      deferredOutcome: "idle",
    };
    const restarted = reduceDelayedControl(holding, { type: "busy.start" }, 260);
    expect(restarted.state.busy).toBe(true);
    expect(restarted.state.phase).toBe("loading");
    expect(restarted.state.loadingSince).toBe(260);
    expect(restarted.state.deferredOutcome).toBeNull();
    expect(restarted.nextTimerMs).toBeNull();
  });

  it("interrupts a held success phase on reset or when a new operation starts", () => {
    const success: DelayedControlState = {
      busy: false,
      phase: "success",
      loadingSince: null,
      deferredOutcome: null,
    };
    const reset = reduceDelayedControl(success, { type: "reset" }, 200);
    expect(reset.state.phase).toBe("idle");
    expect(reset.nextTimerMs).toBeNull();

    const restarted = reduceDelayedControl(success, { type: "busy.start" }, 200);
    expect(restarted.state.busy).toBe(true);
    expect(restarted.state.phase).toBe("idle");
    expect(restarted.nextTimerMs).toBe(controlMotion.busyDelay);
  });

  it("returns the exact state reference on no-op reset while busy or holding loading so active timers stay intact", () => {
    const waitingForDelay: DelayedControlState = {
      busy: true,
      phase: "idle",
      loadingSince: null,
      deferredOutcome: null,
    };
    const holdingLoading: DelayedControlState = {
      busy: false,
      phase: "loading",
      loadingSince: 150,
      deferredOutcome: "success",
    };
    for (const state of [waitingForDelay, holdingLoading]) {
      const result = reduceDelayedControl(state, { type: "reset" }, 200);
      expect(result.state).toBe(state);
      expect(result.nextTimerMs).toBeNull();
    }
  });

  it("enters loading immediately when busyDelay is zero", () => {
    const timing = { ...controlMotion, busyDelay: 0 };
    const started = reduceDelayedControl(initialDelayedControlState, { type: "busy.start" }, 50, timing);
    expect(started.state.phase).toBe("loading");
    expect(started.state.loadingSince).toBe(50);
    expect(started.nextTimerMs).toBeNull();
  });
});

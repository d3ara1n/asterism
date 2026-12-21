import { describe, expect, it } from "vitest";
import { executionPhase, executionRow } from "./execution-phase";

describe("Execution row handoff", () => {
  const working = { running: true, activeTail: true, hasFooter: false, activity: null, operation: undefined };

  it("reserves the working row when execution stops before the history read", () => {
    expect(executionRow({ ...working, running: false })).toBe("reserved");
    expect(executionRow({ ...working, running: false, activeTail: false })).toBeNull();
  });

  it("yields to an early footer unless separate work still needs a status", () => {
    const answered = { ...working, hasFooter: true };
    expect(executionRow(answered)).toBeNull();
    expect(executionRow({ ...answered, operation: "compression" })).toBe("status");
  });
});

describe("Execution phase", () => {
  it("Shows maintenance operation even while a retry is recorded", () => {
    expect(executionPhase({ attempt: 2, max: 5, resumeAt: 9000 }, "compression", 2000)).toEqual({ kind: "compressing" });
    expect(executionPhase({ attempt: 2, max: 5, resumeAt: 9000 }, "pruning", 2000)).toEqual({ kind: "pruning" });
  });

  it("Distinguishes a running retry from a retry wait", () => {
    expect(executionPhase(null, undefined, 0)).toEqual({ kind: "working" });
    expect(executionPhase({ attempt: 2, max: 5, resumeAt: null }, undefined, 0)).toEqual({ kind: "retrying", attempt: 2, max: 5 });
  });

  it("Rounds the countdown up and stops at zero once the retry is due", () => {
    expect(executionPhase({ attempt: 1, max: 3, resumeAt: 5000 }, undefined, 2001)).toEqual({ kind: "waiting", attempt: 1, max: 3, seconds: 3 });
    expect(executionPhase({ attempt: 1, max: 3, resumeAt: 5000 }, undefined, 6000)).toMatchObject({ seconds: 0 });
  });
});

import { describe, expect, it } from "vitest";
import type { AgentStep } from "./contract.ts";
import { summarizeStepsHud } from "./hud-state.ts";

const step = (status: AgentStep["status"], title = status): AgentStep => ({ title, status });

describe("summarizeStepsHud", () => {
  it("keeps primary progress tone while active without failures", () => {
    const result = summarizeStepsHud([step("done"), step("in_progress"), step("pending"), step("pending")]);
    expect(result).toMatchObject({
      progress: 0.25,
      header: "in_progress",
      headerTone: "progress",
      progressTone: "progress",
      allEnded: false,
    });
  });

  it("shifts progress bar to warning while still active after a failure", () => {
    const result = summarizeStepsHud([step("failed"), step("in_progress"), step("pending"), step("pending")]);
    expect(result).toMatchObject({
      progress: 0.25,
      header: "in_progress",
      headerTone: "progress",
      progressTone: "warning",
      allEnded: false,
    });
  });

  it("uses neutral header with warning progress when paused with pending steps after a failure", () => {
    const result = summarizeStepsHud([step("done"), step("failed"), step("pending"), step("pending")]);
    expect(result).toMatchObject({
      progress: 0.5,
      header: "pending",
      headerTone: "neutral",
      progressTone: "warning",
      allEnded: false,
    });
  });

  it("reports success for all-done and done-plus-skipped lists without failures", () => {
    expect(summarizeStepsHud([step("done"), step("done")])).toMatchObject({
      progress: 1,
      header: "completed",
      headerTone: "success",
      progressTone: "success",
      allEnded: true,
    });
    expect(summarizeStepsHud([step("done"), step("skipped")])).toMatchObject({
      progress: 1,
      header: "completed",
      headerTone: "success",
      progressTone: "success",
      allEnded: true,
    });
  });

  it("reports warning for terminal lists with both done and failed steps", () => {
    const result = summarizeStepsHud([step("done"), step("failed"), step("skipped")]);
    expect(result).toMatchObject({
      progress: 1,
      header: "partial_failure",
      headerTone: "warning",
      progressTone: "warning",
      allEnded: true,
    });
  });

  it("reports error when terminal failures occur with no completed steps", () => {
    expect(summarizeStepsHud([step("failed"), step("failed")])).toMatchObject({
      progress: 1,
      header: "failed",
      headerTone: "error",
      progressTone: "error",
      allEnded: true,
    });
    expect(summarizeStepsHud([step("failed"), step("skipped")])).toMatchObject({
      progress: 1,
      header: "failed",
      headerTone: "error",
      progressTone: "error",
      allEnded: true,
    });
  });

  it("reports neutral skipped state when every step is skipped", () => {
    const result = summarizeStepsHud([step("skipped"), step("skipped")]);
    expect(result).toMatchObject({
      progress: 1,
      header: "skipped",
      headerTone: "neutral",
      progressTone: "neutral",
      allEnded: true,
    });
  });
});

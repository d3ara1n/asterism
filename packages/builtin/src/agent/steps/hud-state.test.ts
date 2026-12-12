import { describe, expect, it } from "vitest";
import type { AgentStep } from "./contract.ts";
import { summarizeStepsHud } from "./hud-state.ts";

const step = (status: AgentStep["status"], title = status): AgentStep => ({ title, status });

describe("summarizeStepsHud", () => {
  it("keeps the active header and counts earlier failures as ended", () => {
    const result = summarizeStepsHud([step("failed"), step("in_progress"), step("pending"), step("pending")]);
    expect(result).toMatchObject({
      counts: { ended: 1, total: 4, failed: 1 },
      header: "in_progress",
      headerTone: "progress",
    });
  });

  it("keeps the header neutral while steps are pending after a failure", () => {
    const result = summarizeStepsHud([step("done"), step("failed"), step("pending"), step("pending")]);
    expect(result).toMatchObject({
      header: "pending",
      headerTone: "neutral",
    });
  });

  it("reports success for all-done and done-plus-skipped lists without failures", () => {
    expect(summarizeStepsHud([step("done"), step("done")])).toMatchObject({
      header: "completed",
      headerTone: "success",
    });
    expect(summarizeStepsHud([step("done"), step("skipped")])).toMatchObject({
      counts: { ended: 2, done: 1 },
      header: "completed",
      headerTone: "success",
    });
  });

  it("reports warning for terminal lists with both done and failed steps", () => {
    const result = summarizeStepsHud([step("done"), step("failed"), step("skipped")]);
    expect(result).toMatchObject({
      header: "partial_failure",
      headerTone: "warning",
    });
  });

  it("reports error when terminal failures occur with no completed steps", () => {
    expect(summarizeStepsHud([step("failed"), step("failed")])).toMatchObject({
      header: "failed",
      headerTone: "error",
    });
    expect(summarizeStepsHud([step("failed"), step("skipped")])).toMatchObject({
      header: "failed",
      headerTone: "error",
    });
  });

  it("reports neutral skipped state when every step is skipped", () => {
    const result = summarizeStepsHud([step("skipped"), step("skipped")]);
    expect(result).toMatchObject({
      header: "skipped",
      headerTone: "neutral",
    });
  });
});

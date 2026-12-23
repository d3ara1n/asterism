import { expect, it, vi } from "vitest";
import type { ObjectExecutor } from "@asterism-app/sdk/runtime";
import { createAgentFeedback } from "./feedback-state.ts";

// Consecutive failures can share a position; changing diagnostic origin must not lose a notice or move it to a notification.
it("Keeps model and software feedback at their occurrence positions and releases it with the resource", () => {
  let nodeId = "input";
  const publish = vi.fn(), commit = vi.fn();
  const object = {
    ref: { id: "agent" }, session: { snapshot: () => ({ position: { nodeId } }) },
    invalidate: vi.fn(), events: { publish }, commit,
  } as unknown as ObjectExecutor;
  const state = createAgentFeedback();
  const initial = state.get(object);
  const model = { level: "error" as const, origin: "model" as const, code: "provider_error", message: "HTTP 429" };
  state.report(object, { ...model, origin: "software", code: "execution_failed", message: "fetch failed" });
  state.report(object, model);
  state.report(object, { ...model, message: "HTTP 500" });
  nodeId = "answer";
  const software = { ...model, origin: "software" as const, code: "event_delivery", message: "Disk unavailable" };
  state.report(object, software);
  expect(state.get(object).inline.map(item => [item.afterNodeId, item.message])).toEqual([
    ["input", "fetch failed"], ["input", "HTTP 429"], ["input", "HTTP 500"], ["answer", "Disk unavailable"],
  ]);
  expect(new Set(state.get(object).inline.map(item => item.id)).size).toBe(4);
  expect(state.get(object).inline.at(-1)).toMatchObject(software);
  expect(publish).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
  state.compacted(object, nodeId);
  expect(state.get(object).manualThrough).toBe("answer");
  state.delete(object.ref.id);
  expect(state.get(object)).toEqual(initial);
});

// Error feedback may be appended during compaction; finalizing the activity must preserve it, hand successful activity over to persistent records, and keep failures/cancellations at their original positions.
it("Hands off compaction activity according to outcome; successful retries do not erase earlier failures or intervening feedback", () => {
  let nodeId = "input";
  const object = { ref: { id: "agent" }, session: { snapshot: () => ({ position: { nodeId } }) },
    invalidate: vi.fn(), events: { publish: vi.fn() } } as unknown as ObjectExecutor;
  const state = createAgentFeedback();
  const fail = state.beginMaintenance(object, "compaction");
  expect(state.get(object).maintenance.map(value => [value.afterNodeId, value.operation, value.status])).toEqual([["input", "compaction", "running"]]);
  state.report(object, { level: "error", origin: "software", code: "context_compaction_failed", message: "Failed" });
  fail("failed");
  nodeId = "next";
  state.beginMaintenance(object, "pruning")("completed");
  state.beginMaintenance(object, "compaction")("cancelled");
  expect(state.get(object).maintenance.map(value => [value.afterNodeId, value.operation, value.status])).toEqual([
    ["input", "compaction", "failed"], ["next", "compaction", "cancelled"],
  ]);
  expect(state.get(object).inline.map(value => value.message)).toEqual(["Failed"]);
});

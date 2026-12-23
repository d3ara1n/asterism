import { expect, it, vi } from "vitest";
import { present } from "@asterism-app/sdk/contracts";
import type { ObjectExecutor } from "@asterism-app/sdk/runtime";
import { AgentView } from "./data.ts";
import { diagnosticFeedback } from "./feedback.ts";
import { createAgentFeedback } from "./feedback-state.ts";

// Optional values absent from model events must not turn a recoverable failure into a card encoding error.
it("delivers failures before and during a response through the card's JSON boundary", () => {
  const feedback = [
    diagnosticFeedback({ level: "error", origin: "model", code: "provider_error", message: "Unavailable" }),
    diagnosticFeedback({ level: "error", origin: "model", code: "websocket_transport", message: "Disconnected",
      responseId: "r", details: { message: "Socket closed" } }),
  ].map((notice, i) => ({ ...notice, id: `feedback:${i}`, afterNodeId: "input" }));
  const card = present(AgentView, {
    agentId: "a", selection: null, executionState: "running", executionStartedAt: 1,
    drafts: [], recentTool: null, lastTask: null, prediction: null, islandSummaries: { tools: {}, result: null },
    manualThrough: null, activity: null, feedback,
  });
  expect(card.data).toMatchObject({ feedback: [
    { level: "error", message: "Unavailable" },
    { level: "warning", responseId: "r", details: { message: "Socket closed" } },
  ] });
});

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
  expect(state.get(object).entries.map(item => [item.afterNodeId, "message" in item && item.message])).toEqual([
    ["input", "fetch failed"], ["input", "HTTP 429"], ["input", "HTTP 500"], ["answer", "Disk unavailable"],
  ]);
  expect(new Set(state.get(object).entries.map(item => item.id)).size).toBe(4);
  expect(state.get(object).entries.at(-1)).toMatchObject(software);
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
  state.report(object, { level: "error", origin: "model", code: "provider_error", message: "Unavailable" });
  const fail = state.beginMaintenance(object, "compaction");
  expect(state.get(object).entries.at(-1)).toMatchObject({ afterNodeId: "input", operation: "compaction", status: "running" });
  state.report(object, { level: "error", origin: "software", code: "context_compaction_failed", message: "Failed" });
  fail("failed");
  nodeId = "next";
  state.beginMaintenance(object, "pruning")("completed");
  state.beginMaintenance(object, "compaction")("cancelled");
  expect(state.get(object).entries).toMatchObject([
    { afterNodeId: "input", message: "Unavailable" },
    { afterNodeId: "input", operation: "compaction", status: "failed" },
    { afterNodeId: "input", message: "Failed" },
    { afterNodeId: "next", operation: "compaction", status: "cancelled" },
  ]);
});

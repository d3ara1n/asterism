import { describe, expect, it } from "vitest";
import type { RecordQuery, SessionRecord, ToolOutcome } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { ContextCheckpoint, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records";
import { nodeView } from "@asterism-app/runtime/session/view";
import { agentSource, call, event, message, node, text } from "@asterism-app/runtime/session/test-nodes";
import { ConversationHistoryWindow } from "./history-window";
import { readAgentSteps, readConversation } from "./read-history";
import { conversationTimeline, withLive } from "./timeline";
import { UpdateStepsResult } from "../steps/contract";

const completion = { finishReason: "stop", rawFinishReason: null, providerResponseId: null,
  usage: { input: 100, output: 10, total: 110, cacheRead: 50, cacheWrite: null, reasoning: null } };
function fixture(nodes: ReturnType<typeof node>[]) {
  const snapshot = sessionSnapshot(nodeView("s", "", nodes, nodes.at(-1)?.id ?? null));
  const reads: string[] = [];
  const remote = { ...snapshot, records: { ...snapshot.records, async all(query: RecordQuery) {
    const records = snapshot.records.all(query);
    reads.push(...records.map(record => record.id));
    return records;
  } } } as unknown as RendererSessionSnapshot;
  return { remote, reads };
}

describe("Conversation display reads", () => {
  it("has no earlier page for a new Agent even when the session already spans multiple pages", async () => {
    const path = Array.from({ length: 150 }, (_, i) => node(`other-${i}`, i ? `other-${i - 1}` : null, message("b", "Other Agent")));
    const { remote, reads } = fixture(path);
    const result = await readConversation(remote, new ConversationHistoryWindow("a"));
    expect(result.earlier).toBe(false);
    expect(withLive(conversationTimeline(result.projection, false), [])).toEqual([]);
    expect(reads).toEqual([]);
  });

  it("loads a bounded chunk of this Agent's records despite interleaved Agent and diagnostic records, then expands to the start", async () => {
    const path: ReturnType<typeof node>[] = [];
    for (let i = 0; i < 150; i++) {
      path.push(node(`own-${i}`, path.at(-1)?.id ?? null, message("a", "Reader's input")),
        node(`other-${i}`, `own-${i}`, message("b", "Other Agent")),
        node(`diagnostic-${i}`, `other-${i}`, event("example/diagnostic", {}, { source: agentSource("a") })));
    }
    const { remote } = fixture(path);
    const window = new ConversationHistoryWindow("a");
    const messages = (result: Awaited<ReturnType<typeof readConversation>>) => conversationTimeline(result.projection, false).items
      .filter(item => item.kind === "message").map(item => item.id);
    const first = await readConversation(remote, window);
    expect(first.earlier).toBe(true);
    expect(first.later).toBe(false);
    expect(messages(first).length).toBeGreaterThanOrEqual(80);
    expect(messages(first).length).toBeLessThan(150);
    expect(messages(first).at(-1)).toBe("own-149");

    let current = first;
    while (current.earlier) {
      window.expand(current.index);
      current = await readConversation(remote, window);
    }
    expect(messages(current)).toEqual(Array.from({ length: 150 }, (_, i) => `own-${i}`));
    expect(current.earlier).toBe(false);
  });

  it("renders the boundary summary when teleported to keptFrom even after the later summary occurrence is outside the window", async () => {
    const path = Array.from({ length: 300 }, (_, i) => node(`m-${i}`, i ? `m-${i - 1}` : null, message("a", `Input ${i}`)));
    path.push(node("summary", "m-299", event(ContextCheckpoint.id, {
      content: { kind: "summary", text: "Compacted handoff" }, keptFrom: "m-50", model: "p/m", tokensBefore: 1000, completion,
    }, { source: agentSource("a") })));
    const { remote } = fixture(path);
    const window = new ConversationHistoryWindow("a");
    const initial = await readConversation(remote, window);
    expect(window.locate(initial.index, "m-52")).toBe("teleported");
    const teleported = await readConversation(remote, window);
    expect(teleported.earlier).toBe(false);
    expect(teleported.later).toBe(true);
    const timeline = withLive(conversationTimeline(teleported.projection, false), []);
    expect(timeline[0]).toEqual({ kind: "compression-boundary", id: "compression-boundary:summary", checkpoint: { kind: "summary", text: "Compacted handoff" } });
    expect(timeline[1]).toMatchObject({ kind: "message", id: "m-50" });
    expect(timeline.some(item => item.id === "summary")).toBe(false);
  });

  it("computes logical Steps independently of the conversation viewport window", async () => {
    const path: ReturnType<typeof node>[] = [];
    for (let i = 0; i < 200; i++) {
      path.push(node(`m-${i}`, path.at(-1)?.id ?? null, message("a", `Turn ${i}`)));
    }
    const stepTool = call("a", "latest-resp", 0, "update_steps", { outcome: null });
    const stepOutcome: ToolOutcome = {
      kind: "succeeded",
      implementation: { id: UpdateStepsResult.id },
      data: { steps: [{ title: "Ship residency window", status: "in_progress" }] },
      model: [{ kind: "text", text: "Updated" }],
    };
    path.push(node("step-call", "m-199", event(ToolExecution.id, {
      input: (stepTool.data as { block: SessionRecord["data"] }).block,
      output: stepOutcome,
    }, { source: agentSource("a") })));
    const { remote } = fixture(path);
    const window = new ConversationHistoryWindow("a");
    const initial = await readConversation(remote, window);
    // Teleport conversation view far away from the tip.
    expect(window.locate(initial.index, "m-5")).toBe("teleported");
    const historical = await readConversation(remote, window);
    expect(historical.later).toBe(true);

    // Logical Steps read still reflects the latest active plan at the timeline tip.
    const steps = await readAgentSteps(remote, "a", window.stepsPrefix);
    expect(steps?.steps).toEqual([{ title: "Ship residency window", status: "in_progress" }]);
  });

  it("advances the Steps prefix cache incrementally without rescanning early history after growing past the refresh limit", async () => {
    const path: ReturnType<typeof node>[] = [];
    const stepTool = call("a", "early-resp", 0, "update_steps", { outcome: null });
    const stepOutcome: ToolOutcome = {
      kind: "succeeded",
      implementation: { id: UpdateStepsResult.id },
      data: { steps: [{ title: "Keep incremental refresh", status: "in_progress" }] },
      model: [{ kind: "text", text: "Updated" }],
    };
    path.push(node("m-0", null, message("a", "Start")));
    path.push(node("early-steps", "m-0", event(ToolExecution.id, {
      input: (stepTool.data as { block: SessionRecord["data"] }).block,
      output: stepOutcome,
    }, { source: agentSource("a") })));
    for (let i = 1; i <= 120; i++) {
      path.push(node(`c-${i}`, path.at(-1)!.id, call("a", `resp-${i}`, 0, `call-${i}`)));
    }

    const window = new ConversationHistoryWindow("a");
    const first = await readAgentSteps(fixture(path).remote, "a", window.stepsPrefix);
    expect(first?.steps).toEqual([{ title: "Keep incremental refresh", status: "in_progress" }]);
    const firstCachedBefore = window.stepsPrefix.entry?.before;
    expect(firstCachedBefore).toBeDefined();

    // Grow by 80 more calls (> stepsRefreshLimit = 64) so `from` advances ahead of `firstCachedBefore`.
    for (let i = 121; i <= 200; i++) {
      path.push(node(`c-${i}`, path.at(-1)!.id, call("a", `resp-${i}`, 0, `call-${i}`)));
    }
    const { remote, reads } = fixture(path);
    const second = await readAgentSteps(remote, "a", window.stepsPrefix);
    expect(second?.steps).toEqual([{ title: "Keep incremental refresh", status: "in_progress" }]);
    // Must not rescan early history (c-1..c-80 or early-steps); only the recent window + delta after firstCachedBefore.
    expect(reads).not.toContain("early-steps");
    expect(reads).not.toContain("c-1");
    expect(reads).not.toContain("c-50");
    expect(window.stepsPrefix.entry?.before).not.toBe(firstCachedBefore);
  });

  // Generic operations and other Agents may carry large bodies; positional feedback still belongs after those records.
  it("reads only this Agent's conversation bodies while preserving unrelated feedback anchors and turn measurements", async () => {
    const tool = call("a", "work", 0, "c", { outcome: null });
    const outcome = { kind: "succeeded", data: { entries: ["main.ts"] }, model: [{ kind: "text", text: "main.ts" }] } satisfies ToolOutcome;
    const { remote, reads } = fixture([
      node("input", null, message("a", "Inspect")),
      node("operation", "input", event(ToolExecution.id, { input: (tool.data as { block: SessionRecord["data"] }).block, output: outcome }, { source: agentSource("a") })),
      node("unrelated", "operation", event("example/huge-result", { body: "Not needed by this conversation" })),
      node("other", "unrelated", text("b", "other", 0, "Another Agent's private response")),
      node("reply", "other", text("a", "final", 0, "Done", { completion })),
    ]);
    const result = await readConversation(remote, new ConversationHistoryWindow("a"));
    expect(new Set(reads)).toEqual(new Set(["input", "operation", "reply"]));
    const timeline = withLive(conversationTimeline(result.projection, false, [
      { id: "notice", afterNodeId: "unrelated", form: "occurrence", code: "info", message: "At this position" },
    ], [{ id: "compression-failed", operation: "compression", afterNodeId: "other", status: "failed" }]), []);
    expect(timeline.map(item => item.id)).toEqual(["input", "operation", "notice", "compression-failed", "reply", "turn-metrics:input"]);
    expect(timeline.at(-1)).toMatchObject({ incomplete: false, replyMarkdown: "Done", metrics: { count: 2, usage: { input: { value: 100 } } } });
    expect(timeline.find(item => item.id === "operation")).toMatchObject({ kind: "toolcall", outcome });
  });

  // A compression boundary can point at a host record with no display body; excluding it must not invalidate the range.
  it("keeps a metadata-only compression boundary without reading its body or resurrecting earlier output", async () => {
    const { remote, reads } = fixture([
      node("input", null, message("a", "Work")),
      node("old", "input", text("a", "old", 0, "Earlier progress")),
      node("kept", "old", event("example/checkpoint", { large: "Unused checkpoint data" })),
      node("reply", "kept", text("a", "final", 0, "Retained answer", { completion })),
      node("summary", "reply", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Compacted" }, keptFrom: "kept", model: "p/m", tokensBefore: 1000, completion }, { source: agentSource("a") })),
    ]);
    const result = await readConversation(remote, new ConversationHistoryWindow("a"));
    expect(reads).not.toContain("kept");
    const timeline = withLive(conversationTimeline(result.projection, false), []);
    expect(timeline.map(item => item.id)).toEqual(["compression-boundary:summary", "reply", "summary", "turn-metrics:input"]);
    expect(timeline.at(-1)).toMatchObject({ metrics: { count: 2 }, replyMarkdown: "Retained answer" });
    expect(timeline[0]).toMatchObject({ kind: "compression-boundary", checkpoint: { kind: "summary", text: "Compacted" } });
  });

  it("pins the open reader and opens new readers at the latest checkpoint across models without retaining provider payloads", async () => {
    const summary = (body: string, keptFrom: string) => event(ContextCheckpoint.id,
      { content: { kind: "summary", text: body }, keptFrom, model: "p/m", tokensBefore: 1000, completion }, { source: agentSource("a") });
    const path = [
      node("old", null, message("a", "Earlier")),
      node("kept", "old", message("a", "Retained")),
      node("first-summary", "kept", summary("First handoff", "kept")),
    ];
    const window = new ConversationHistoryWindow("a");
    await readConversation(fixture(path).remote, window);
    path.push(node("newer", "first-summary", message("a", "Newer")),
      node("native", "newer", event(ContextCheckpoint.id, {
        content: { kind: "native", protocol: "openai-responses", payload: { encrypted: "private" } },
        keptFrom: "newer", model: "p/other", tokensBefore: 1000, completion,
      }, { source: agentSource("a") })));
    const { remote } = fixture(path);
    const existing = await readConversation(remote, window);
    const reopened = await readConversation(remote, new ConversationHistoryWindow("a"));
    const items = (result: typeof existing) => withLive(conversationTimeline(result.projection, false), []);
    expect(items(existing)[0]).toMatchObject({ kind: "compression-boundary", checkpoint: { kind: "summary", text: "First handoff" } });
    expect(items(reopened)[0]).toMatchObject({ kind: "compression-boundary", checkpoint: { kind: "native", protocol: "openai-responses", model: "p/other" } });
    expect(JSON.stringify(reopened.projection)).not.toContain("private");
    expect(items(existing).some(item => item.id === "kept")).toBe(true);
    expect(items(reopened).some(item => item.id === "kept")).toBe(false);
  });

  // Provider continuations and completion extensions can duplicate entire requests; only user-visible text and aggregate measurements survive the read.
  it("releases provider-only payloads after projection and recomposes live feedback without carrying original bodies", async () => {
    const continuation = "provider-continuation:" + "x".repeat(100_000);
    const diagnostics = "request-diagnostics:" + "y".repeat(100_000);
    const { remote } = fixture([
      node("input", null, message("a", "Question")),
      node("reply", "input", text("a", "final", 0, "Answer", { continuation,
        completion: { ...completion, extensions: [{ contract: { id: "example/diagnostics" }, data: { request: diagnostics } }] } })),
    ]);
    const result = await readConversation(remote, new ConversationHistoryWindow("a"));
    const retained = JSON.stringify(result);
    expect(retained).not.toContain(continuation);
    expect(retained).not.toContain(diagnostics);
    const running = withLive(conversationTimeline(result.projection, true), []);
    expect(running.map(item => item.id)).toEqual(["input", "reply", "turn-metrics:input"]);
    const settled = withLive(conversationTimeline(result.projection, false, [
      { id: "late", afterNodeId: "reply", form: "occurrence", code: "info", message: "New feedback" },
    ]), []);
    expect(settled.map(item => item.id)).toEqual(["input", "reply", "late", "turn-metrics:input"]);
    expect(settled.at(-1)).toMatchObject({ replyMarkdown: "Answer", metrics: { count: 1, usage: { input: { value: 100 } } } });
  });
});

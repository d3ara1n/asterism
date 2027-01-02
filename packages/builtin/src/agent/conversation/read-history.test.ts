import { describe, expect, it } from "vitest";
import type { SessionRecord, ToolOutcome } from "@asterism-app/sdk/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { ContextCheckpoint, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { historyFixture as fixture } from "../../shared/history-fixture";
import { agentSource, call, event, message, node, text } from "@asterism-app/runtime/session/test-nodes";
import { ConversationHistoryWindow } from "./history-window";
import { observeHistory } from "./history-observation";
import { readAgentSteps, readConversation, readConversationView } from "./read-history";
import { conversationTimeline, withLive } from "./timeline";
import { UpdateStepsResult } from "../steps/contract";

const completion = { finishReason: "stop", rawFinishReason: null, providerResponseId: null,
  usage: { input: 100, output: 10, total: 110, cacheRead: 50, cacheWrite: null, reasoning: null } };

describe("Agent history dependencies", () => {
  it("does not materialize settled prefix metadata again on a repeated snapshot or a foreign append", () => {
    const old = node("old", null, text("a", "first", 0, "Done"));
    const pending = { ...node("pending", old.id, call("a", "work", 0, "tool", { outcome: null })), pending: true };
    const latest = node("latest", pending.id, text("a", "later", 0, "More"));
    const indexed = new Set<string>();
    const tracked = (snapshot: RendererSessionSnapshot): RendererSessionSnapshot => ({
      ...snapshot, records: { ...snapshot.records, index(query) {
        const records = snapshot.records.index(query);
        for (const record of records) indexed.add(record.id);
        return records;
      } },
    });
    const initial = tracked(fixture([old, pending, latest]).remote);
    const appended = tracked(fixture([old, pending, latest, node("other", latest.id, message("b", "Hello"))]).remote);
    for (const read of ["conversation", "steps", "measurements"] as const) {
      const previous = observeHistory(null, initial, "a", read);
      indexed.clear();
      observeHistory(previous, initial, "a", read);
      expect(observeHistory(previous, appended, "a", read)?.snapshot).toBe(initial);
      expect(indexed.has(old.id)).toBe(false);
    }
  });

  it("reuses all three reads across another Agent's reply, but includes a later feedback anchor on that reply", async () => {
    const input = node("input", null, message("a", "Inspect"));
    const initial = fixture([input]).remote;
    const { remote, reads } = fixture([input, node("other", input.id, text("b", "other", 0, "Done"))]);
    for (const read of ["conversation", "steps", "measurements"] as const) {
      const observation = observeHistory(null, initial, "a", read);
      expect(observeHistory(observation, remote, "a", read)?.snapshot).toBe(initial);
    }
    const feedback = [{ id: "notice", afterNodeId: "other", level: "info", code: "info", message: "Here" }] as const;
    const previous = observeHistory(null, initial, "a", "conversation");
    const selected = observeHistory(previous, remote, "a", "conversation", null, feedback)!;
    const result = await readConversationView(selected.snapshot, new ConversationHistoryWindow("a"));
    expect(conversationTimeline(result.projection, false, feedback).items.map(item => item.id)).toEqual(["input", "notice"]);
    expect(reads).not.toContain("other");
  });

  it("refreshes a completed operation even when the latest own record and cursor did not change", () => {
    const input = node("input", null, message("a", "Work"));
    const request = call("a", "work", 0, "tool", { outcome: null });
    const pending = { ...node("pending", input.id, request), pending: true };
    const later = node("later", pending.id, message("a", "More"));
    const initial = fixture([input]).remote;
    const before = fixture([input, pending, later]).remote;
    const after = fixture([input, { ...node("pending", input.id, call("a", "work", 0, "tool")), pending: false }, later]).remote;
    for (const read of ["conversation", "steps", "measurements"] as const) {
      const previous = observeHistory(observeHistory(null, initial, "a", read), before, "a", read);
      expect(previous?.snapshot).toBe(before);
      expect(observeHistory(previous, after, "a", read)?.snapshot).toBe(after);
    }
  });

  it("separates run history and ungrouped Steps while measurements follow executions across groups", () => {
    const input = node("input", null, message("a", "Start"));
    const before = fixture([input]).remote;
    const after = fixture([input, node("run-reply", input.id, { ...text("a", "reply", 0, "Run", { completion }), group: "run" })]).remote;
    const selected = (read: "conversation" | "steps" | "measurements", group: string | null = null) =>
      observeHistory(observeHistory(null, before, "a", read, group), after, "a", read, group)?.snapshot;
    expect(selected("conversation")).toBe(before);
    expect(selected("steps")).toBe(before);
    expect(selected("conversation", "run")).toBe(after);
    expect(selected("measurements")).toBe(after);
  });

  it("ignores run checkpoints for measurements without letting one mask an earlier Agent checkpoint", () => {
    const checkpoint = event(ContextCheckpoint.id, {}, { source: agentSource("a") });
    const input = node("input", null, message("a", "Start"));
    const previous = observeHistory(null, fixture([input]).remote, "a", "measurements");
    const run = node("run", input.id, { ...checkpoint, group: "run" });
    expect(observeHistory(previous, fixture([input, run]).remote, "a", "measurements")).toBe(previous);
    const own = node("own", run.id, checkpoint);
    const after = fixture([input, run, own, node("later", own.id, { ...checkpoint, group: "run" })]).remote;
    expect(observeHistory(previous, after, "a", "measurements")?.snapshot).toBe(after);
  });

  it("drops a previous observation when rewinding or branching past its foreign tip", () => {
    const input = node("input", null, message("a", "Start"));
    const before = fixture([input, node("old", input.id, message("b", "Old"))]).remote;
    const previous = observeHistory(null, before, "a", "conversation");
    const rewind = fixture([input]).remote;
    const branch = fixture([input, node("new", input.id, message("b", "New"))]).remote;
    expect(observeHistory(previous, rewind, "a", "conversation")?.snapshot).toBe(rewind);
    expect(observeHistory(previous, branch, "a", "conversation")?.snapshot).toBe(branch);
  });
});

describe("Conversation display reads", () => {
  it("pages back through a run's compaction without measuring or navigating other groups or resources", async () => {
    const { remote, reads } = fixture([
      node("input", null, { ...message("a", "Start"), group: "run" }),
      node("tool", "input", { ...call("a", "work", 0, "read"), group: "run" }),
      node("other", "tool", { ...message("a", "Another run"), group: "other" }),
      node("foreign", "other", { ...message("b", "Another resource"), group: "run" }),
      node("plain", "foreign", message("a", "Ungrouped")),
      node("summary", "plain", { ...event(ContextCheckpoint.id, {
        content: { kind: "summary", text: "Handoff" }, compactedThrough: "tool", model: "p/m", tokensBefore: 1000, completion,
      }, { source: agentSource("a") }), group: "run" }),
      node("reply", "summary", { ...text("a", "done", 0, "Finished", { completion }), group: "run" }),
      node("outside", "reply", text("a", "outside", 0, "Other answer", { completion })),
    ]);
    const window = new ConversationHistoryWindow("a", "run", { chunkSize: 2, maxChunkSize: 2, initialSize: 2 });
    const tail = await readConversationView(remote, window);
    expect(tail.outline.chapters.map(input => input.id)).toEqual(["input"]);
    const saved = conversationTimeline(tail.projection, false);
    expect(saved.items.map(item => item.id)).toEqual(["summary", "reply"]);
    expect(saved.tail).toMatchObject({ inputId: "input", replyMarkdown: "Finished", metrics: { count: 2, toolCalls: 1 } });
    expect(window.locate(tail.index, "input")).toBe("teleported");
    const head = await readConversationView(remote, window);
    expect(conversationTimeline(head.projection, false).items[0]).toMatchObject({ id: "input" });
    expect(new Set(reads)).toEqual(new Set(["input", "tool", "summary", "reply"]));

    reads.length = 0;
    const agent = new ConversationHistoryWindow("a");
    const ordinary = await readConversationView(remote, agent);
    expect(agent.locate(ordinary.index, "input")).toBe("missing");
    expect(ordinary.outline.chapters.map(input => input.id)).toEqual(["plain"]);
    expect(new Set(reads)).toEqual(new Set(["plain", "outside"]));
  });

  it("moves an open reader only on manual completion, without reloading the old turn or duplicating segment markers", async () => {
    const path = [
      node("old", null, message("a", "First")),
      node("recent", "old", message("a", "Last")),
      node("interrupted", "recent", text("a", "partial", 0, "Earlier progress", { complete: false })),
    ];
    const window = new ConversationHistoryWindow("a");
    await readConversationView(fixture(path).remote, window);
    const summary = (compactedThrough: string) => event(ContextCheckpoint.id, {
      content: { kind: "summary", text: "Handoff" }, compactedThrough, model: "p/m", tokensBefore: 1000, completion,
    }, { source: agentSource("a") });
    path.push(node("segment", "interrupted", summary("old")));
    const partial = await readConversationView(fixture(path).remote, window);
    expect(partial.outline.chapters.map(item => item.id)).toEqual(["old", "recent"]);
    path.push(node("final", "segment", summary("interrupted")));
    const { remote, reads } = fixture(path);
    const result = await readConversationView(remote, window, undefined, "interrupted");
    expect(reads).not.toContain("recent");
    expect(reads).not.toContain("interrupted");
    expect(result.outline.chapters).toEqual([]);
    expect(window.locate(result.index, "old")).toBe("before-boundary");
    expect(withLive(conversationTimeline(result.projection, false), []).map(row => row.id)).toEqual(["checkpoint-boundary:final"]);

    path.push(node("reply", "final", text("a", "resumed", 0, "Finished", { completion })));
    const resumed = await readConversationView(fixture(path).remote, window, undefined, "interrupted");
    const timeline = withLive(conversationTimeline(resumed.projection, false), []);
    expect(resumed.outline.chapters).toEqual([]);
    expect(timeline.map(row => row.id)).toEqual(["checkpoint-boundary:final", "reply", "turn-metrics:recent"]);
    expect(timeline.at(-1)).toMatchObject({ incomplete: false, replyMarkdown: "Finished", metrics: { count: 2 } });
  });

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

  it("Keeps all retained inputs searchable across jumps without loading distant replies or rereading cached previews", async () => {
    const { remote, reads } = fixture([
      node("old", null, message("a", "Compacted")),
      node("first", "old", message("a", "Inspect")),
      node("other", "first", message("b", "Other Agent")),
      node("extra", "other", message("a", "Also\ncheck the docs", false)),
      node("tool", "extra", call("a", "work", 0, "read")),
      node("reply", "tool", text("a", "done", 0, "Inspected")),
      node("middle", "reply", message("a", "Review")),
      node("answer", "middle", text("a", "review", 0, "Reviewed")),
      node("latest", "answer", message("a", "Finish")),
      node("summary", "latest", event(ContextCheckpoint.id, {
        content: { kind: "summary", text: "Handoff" }, compactedThrough: "old", model: "p/m", tokensBefore: 1000, completion,
      }, { source: agentSource("a") })),
    ]);
    const window = new ConversationHistoryWindow("a", null, { chunkSize: 2, maxChunkSize: 2, initialSize: 2 });
    const tail = await readConversationView(remote, window);
    expect(tail.outline.chapters.map(input => input.id)).toEqual(["first", "extra", "middle", "latest"]);
    expect(tail.outline.preceding).toBe(3);
    expect(tail.outline.chapters[1]).toMatchObject({ summary: "Also check the docs", preview: "Also\ncheck the docs" });
    expect(reads).not.toContain("other");
    expect(reads).not.toContain("old");
    expect(reads).not.toContain("tool");
    expect(reads).not.toContain("reply");

    reads.length = 0;
    expect(window.locate(tail.index, "extra")).toBe("teleported");
    const head = await readConversationView(remote, window);
    expect(head.outline).toEqual({ chapters: tail.outline.chapters, preceding: 0, later: true });
    expect(head.projection.entries.some(entry => entry.value?.kind === "message" && entry.id === "extra")).toBe(true);
    expect(reads).not.toContain("latest");
  });

  it("renders the boundary summary when teleported to the boundary even after the later summary occurrence is outside the window", async () => {
    const path = Array.from({ length: 300 }, (_, i) => node(`m-${i}`, i ? `m-${i - 1}` : null, message("a", `Input ${i}`)));
    path.push(node("summary", "m-299", event(ContextCheckpoint.id, {
      content: { kind: "summary", text: "Compacted handoff" }, compactedThrough: "m-49", model: "p/m", tokensBefore: 1000, completion,
    }, { source: agentSource("a") })));
    const { remote } = fixture(path);
    const window = new ConversationHistoryWindow("a");
    const initial = await readConversation(remote, window);
    expect(window.locate(initial.index, "m-52")).toBe("teleported");
    const teleported = await readConversation(remote, window);
    expect(teleported.earlier).toBe(false);
    expect(teleported.later).toBe(true);
    const timeline = withLive(conversationTimeline(teleported.projection, false), []);
    expect(timeline[0]).toEqual({ kind: "checkpoint-boundary", id: "checkpoint-boundary:summary", checkpoint: { kind: "summary", text: "Compacted handoff" } });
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
      { id: "notice", afterNodeId: "unrelated", level: "info", origin: "software", code: "info", message: "At this position" },
      { id: "compaction-failed", operation: "compaction", afterNodeId: "other", status: "failed" },
    ]), []);
    expect(timeline.map(item => item.id)).toEqual(["input", "operation", "notice", "compaction-failed", "reply", "turn-metrics:input"]);
    expect(timeline.at(-1)).toMatchObject({ incomplete: false, replyMarkdown: "Done", metrics: { count: 2, usage: { input: { value: 100 } } } });
    expect(timeline.find(item => item.id === "operation")).toMatchObject({ kind: "toolcall", outcome });
  });

  // A checkpoint boundary can point at a host record with no display body; excluding it must not invalidate the range.
  it("keeps a metadata-only checkpoint boundary without reading its body or resurrecting earlier output", async () => {
    const { remote, reads } = fixture([
      node("input", null, message("a", "Work")),
      node("old", "input", text("a", "old", 0, "Earlier progress")),
      node("kept", "old", event("example/checkpoint", { large: "Unused checkpoint data" })),
      node("reply", "kept", text("a", "final", 0, "Retained answer", { completion })),
      node("summary", "reply", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Compacted" }, compactedThrough: "old", model: "p/m", tokensBefore: 1000, completion }, { source: agentSource("a") })),
    ]);
    const result = await readConversation(remote, new ConversationHistoryWindow("a"));
    expect(reads).not.toContain("kept");
    const timeline = withLive(conversationTimeline(result.projection, false), []);
    expect(timeline.map(item => item.id)).toEqual(["checkpoint-boundary:summary", "reply", "summary", "turn-metrics:input"]);
    expect(timeline.at(-1)).toMatchObject({ metrics: { count: 2 }, replyMarkdown: "Retained answer" });
    expect(timeline[0]).toMatchObject({ kind: "checkpoint-boundary", checkpoint: { kind: "summary", text: "Compacted" } });
  });

  it("pins the open reader and opens new readers at the latest checkpoint across models without retaining provider payloads", async () => {
    const summary = (body: string, compactedThrough: string) => event(ContextCheckpoint.id,
      { content: { kind: "summary", text: body }, compactedThrough, model: "p/m", tokensBefore: 1000, completion }, { source: agentSource("a") });
    const path = [
      node("old", null, message("a", "Earlier")),
      node("kept", "old", message("a", "Retained")),
      node("first-summary", "kept", summary("First handoff", "old")),
    ];
    const window = new ConversationHistoryWindow("a");
    await readConversation(fixture(path).remote, window);
    path.push(node("newer", "first-summary", message("a", "Newer")),
      node("native", "newer", event(ContextCheckpoint.id, {
        content: { kind: "native", protocol: "openai-responses", payload: { encrypted: "private" } },
        compactedThrough: "first-summary", model: "p/other", tokensBefore: 1000, completion,
      }, { source: agentSource("a") })));
    const { remote } = fixture(path);
    const existing = await readConversation(remote, window);
    const reopened = await readConversation(remote, new ConversationHistoryWindow("a"));
    const items = (result: typeof existing) => withLive(conversationTimeline(result.projection, false), []);
    expect(items(existing)[0]).toMatchObject({ kind: "checkpoint-boundary", checkpoint: { kind: "summary", text: "First handoff" } });
    expect(items(reopened)[0]).toMatchObject({ kind: "checkpoint-boundary", checkpoint: { kind: "native", protocol: "openai-responses", model: "p/other" } });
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
      { id: "late", afterNodeId: "reply", level: "info", origin: "software", code: "info", message: "New feedback" },
    ]), []);
    expect(settled.map(item => item.id)).toEqual(["input", "reply", "late", "turn-metrics:input"]);
    expect(settled.at(-1)).toMatchObject({ replyMarkdown: "Answer", metrics: { count: 1, usage: { input: { value: 100 } } } });
  });
});

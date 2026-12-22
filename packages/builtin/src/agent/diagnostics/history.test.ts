import { describe, expect, it } from "vitest";
import { present, type ModelCompletion } from "@asterism-app/sdk/contracts";
import { sessionView } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { agentSource, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import { ContextPruning, ContextCheckpoint, Execution, AgentRequestContext, AgentInputMessage } from "@asterism-app/builtin-api/contracts";
import { diagnosticHistory } from "./history.ts";

const completion = { finishReason: "stop", rawFinishReason: null, providerResponseId: "upstream-id",
  usage: { input: 100, output: 10, total: 110, cacheRead: 0, cacheWrite: 0, reasoning: 0 } } satisfies ModelCompletion;
// Diagnostics contract: count by actual response identity and distinguish branches using the real parent chain.
describe("Agent diagnostic history", () => {
  // User input alone is not a saved response; actual timing from successful summaries remains consumable.
  it("No diagnostic request exists without a reply, while successful compaction retains timing", () => {
    const timing = { startedAt: "2026-01-01T00:00:00.000Z", endedAt: "2026-01-01T00:00:01.000Z", durationMs: 1000,
      firstOutputMs: null, firstTextMs: null, firstReasoningMs: null, lastOutputMs: null, transport: "http", outputChunks: 0, outcome: "failed" };
    const nodes = [
      node("input", null, message("a", "Start")),
      node("summary", "input", event(ContextCheckpoint.id, { content: { kind: "summary", text: "S" }, compactedThrough: "input", model: "p/m", tokensBefore: 777,
        completion: { ...completion, timing: { ...timing, outcome: "completed" } } }, { source: agentSource("a") })),
    ];
    const result = diagnosticHistory(sessionView(nodeView("s", "", nodes, "summary")), "a", "timeline");
    expect(diagnosticHistory(sessionView(nodeView("s", "", nodes, "input")), "a", "timeline").requests).toEqual([]);
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0]).toMatchObject({ kind: "compaction", completion: { timing: { outcome: "completed" } }, sent: null, reasons: null });
    expect(result.unreadable).toBe(0);
  });

  it("Retains removal reasons for context pruning records without fabricating a summary", () => {
    const nodes = [
      node("input", null, message("a", "Start")),
      node("tool", "input", call("a", "r", 0, "c1", { requestParentId: "input", completion })),
      node("pruning", "tool", event(ContextPruning.id, { reasons: { tool: "Superseded" }, model: "p/m", tokensBefore: 900, completion }, { source: agentSource("a") })),
    ];
    const result = diagnosticHistory(sessionView(nodeView("s", "", nodes, "pruning")), "a", "timeline");
    expect(result.requests[0]).toMatchObject({ kind: "pruning", checkpoint: null, reasons: { tool: "Superseded" }, tokensBefore: 900 });
  });
  it("Response blocks saved out of order count as one request, and current-path and all-branch views do not duplicate shared ancestors", () => {
    const nodes = [
      node("input", null, message("a", "Start")),
      node("last", "input", text("a", "shared", 2, "Done", { requestParentId: "input", completion })),
      node("tool", "last", call("a", "shared", 0, "call", { requestParentId: "input" })),
      node("thought", "tool", thinking("a", "shared", 1, "Thinking", { requestParentId: "input" })),
      node("a-input", "thought", message("a", "Branch A")),
      node("a-answer", "a-input", text("a", "branch-a", 0, "A", { requestParentId: "a-input", completion })),
      node("b-input", "thought", message("a", "Branch B")),
      node("b-answer", "b-input", text("a", "branch-b", 0, "B", { requestParentId: "b-input", completion })),
      node("other", "a-answer", text("b", "another-agent", 0, "Other", { completion })),
    ];
    const snapshot = sessionView(nodeView("s", "", nodes, "other"));
    const current = diagnosticHistory(snapshot, "a", "timeline");
    expect(current.requests.map(request => request.responseId)).toEqual(["branch-a", "shared"]);
    const shared = current.requests[1]!;
    expect(shared.blocks.map(item => item.block.ordinal)).toEqual([0, 1, 2]);
    expect(shared.completion).toEqual(completion);
    expect(shared.relatedInput).toMatchObject({ id: "input", parts: [{ kind: "text", text: "Start" }] });
    const all = diagnosticHistory(snapshot, "a", "session");
    expect(all.requests.map(request => [request.responseId, request.onTimeline])).toEqual([["branch-b", false], ["branch-a", true], ["shared", true]]);
  });

  // Undecodable records are reported separately and cannot contaminate actual response measurements.
  it("Undecodable records remain visible without contributing to actual request measurements", () => {
    const nodes = [
      node("input", null, message("a", "Start")),
      node("answer", "input", text("a", "r", 0, "Done", { requestParentId: "input", completion })),
      node("summary", "answer", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Summary" }, compactedThrough: "input", model: "p/m:off", tokensBefore: 1000, completion }, { source: agentSource("a") })),
      node("invalid", "summary", event(Execution.id, {}, { source: agentSource("a") })),
    ];
    const result = diagnosticHistory(sessionView(nodeView("s", "", nodes, "invalid")), "a", "timeline");
    expect(result.requests).toHaveLength(2);
    expect(result.requests.map(request => request.completion?.usage)).toEqual([completion.usage, completion.usage]);
    expect(result.requests[0]).toMatchObject({ kind: "compaction", model: "p/m:off", checkpoint: { kind: "summary", text: "Summary" }, inputHasFiles: false });
    expect(result.requests[1]).toMatchObject({ responseId: "r", blocks: [{ record: { id: "answer" } }] });
    expect(result.unreadable).toBe(1);
  });

  it("checks files along the actual request path using the selected checkpoint even after another model compacted the path", () => {
    const file = { kind: "file", file: { "$asterism.content": "00000000-0000-4000-8000-000000000001" }, mediaType: "image/png" };
    const selected = (checkpointId: string | null) => ({ ...completion, extensions: [present(AgentRequestContext, { checkpointId })] });
    const nodes = [
      node("original", null, message("a", "Original task")),
      node("file", "original", event(AgentInputMessage.id, { sender: { kind: "user" }, startsTurn: true, parts: [file] }, { source: agentSource("a") })),
      node("before", "file", text("a", "before", 0, "Read file", { requestParentId: "file", completion })),
      node("native", "before", event(ContextCheckpoint.id, {
        content: { kind: "native", protocol: "openai-responses", payload: { encrypted: "private" } },
        compactedThrough: "original", model: "p/native", tokensBefore: 1000, completion,
      }, { source: agentSource("a") })),
      node("recent", "native", message("a", "Continue in text")),
      node("summary", "recent", event(ContextCheckpoint.id, { content: { kind: "summary", text: "File summarized" }, compactedThrough: "native", model: "p/m", tokensBefore: 1000, completion }, { source: agentSource("a") })),
      node("after", "summary", text("a", "after", 0, "Text", { requestParentId: "summary", completion: selected("summary") })),
      node("older", "summary", text("a", "older", 0, "File", { requestParentId: "summary", completion: selected("native") })),
      node("full", "summary", text("a", "full", 0, "File", { requestParentId: "summary", completion: selected(null) })),
      node("unknown", "summary", text("a", "unknown", 0, "Unknown", { requestParentId: "summary", completion })),
      node("branch", "file", text("a", "branch", 0, "Still file", { requestParentId: "file", completion })),
    ];
    const result = diagnosticHistory(sessionView(nodeView("s", "", nodes, "after")), "a", "session");
    expect(result.requests.find(request => request.responseId === "before")?.inputHasFiles).toBe(true);
    expect(result.requests.find(request => request.responseId === "after")?.inputHasFiles).toBe(false);
    expect(result.requests.find(request => request.responseId === "older")?.inputHasFiles).toBe(true);
    expect(result.requests.find(request => request.responseId === "full")?.inputHasFiles).toBe(true);
    expect(result.requests.find(request => request.responseId === "unknown")?.inputHasFiles).toBeNull();
    expect(JSON.stringify(result.requests)).not.toContain("private");
    expect(result.requests.find(request => request.responseId === "branch")?.inputHasFiles).toBe(true);
  });

  // Diagnostics come from the same terminal state; rewinding to a block provides the complete data.
  it("Request diagnostics are saved with terminal state, and rewound paths and branches consume only their own extensions", () => {
    const sent = { checkpointId: "summary", system: [{ kind: "agent" as const, role: "worker", characters: 4 }], tools: ["resource_list"] };
    const nodes = [
      node("input", null, message("a", "Start")),
      node("first", "input", text("a", "first", 0, "One", { requestParentId: "input", completion })),
      node("summary", "first", event(ContextCheckpoint.id, { content: { kind: "summary", text: "S" }, compactedThrough: "input", model: "p/m", tokensBefore: 777, completion }, { source: agentSource("a") })),
      node("second", "summary", text("a", "second", 0, "Two", { requestParentId: "summary",
        completion: { ...completion, extensions: [present(AgentRequestContext, sent)] } })),
      node("branch", "summary", text("a", "branch", 0, "Branch", { requestParentId: "summary", completion })),
    ];
    const result = diagnosticHistory(sessionView(nodeView("s", "", nodes, "second")), "a", "timeline");
    expect(result.requests.find(request => request.responseId === "second")?.sent).toEqual(sent);
    expect(result.requests.find(request => request.responseId === "first")?.sent).toBeNull();
    expect(result.requests.find(request => request.kind === "compaction")).toMatchObject({ tokensBefore: 777, sent: null });
    const branch = diagnosticHistory(sessionView(nodeView("s", "", nodes, "branch")), "a", "timeline");
    expect(branch.requests.some(request => request.responseId === "second")).toBe(false);
    expect(branch.requests.find(request => request.responseId === "branch")?.sent).toBeNull();
  });
});

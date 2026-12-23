import { describe, expect, it } from "vitest";
import type { ModelCompletion, ModelLiveBlock } from "@asterism-app/sdk/contracts";
import { ContextCheckpoint } from "@asterism-app/builtin-api/contracts";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records";
import { nodeView } from "@asterism-app/runtime/session/view";
import { agentSource, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes";
import type { ConversationFeedback, InlineFeedback } from "../feedback";
import { displayedTimeline, liveTimeline, savedTimeline, timelineKey, withLive } from "./timeline";
import { groupConversationProcesses, processSummary, settlingReplyIndex, visibleConversationProcesses } from "./conversation-process";

const completion = { finishReason: "stop", rawFinishReason: null, providerResponseId: null,
  usage: { input: 100, output: 20, total: 120, cacheRead: null, cacheWrite: null, reasoning: null } } satisfies ModelCompletion;
function project(path: ReturnType<typeof node>[], running = false, live: readonly ModelLiveBlock[] = [],
  feedback: readonly ConversationFeedback[] = []) {
  const snapshot = sessionSnapshot(nodeView("s", "", path, path.at(-1)?.id ?? null));
  const saved = savedTimeline(snapshot.records.all({ scope: "timeline" }), "a", running, feedback);
  return groupConversationProcesses(displayedTimeline(withLive(saved, live)), running);
}
const ids = (grouped: ReturnType<typeof project>, open: readonly string[] = []) =>
  visibleConversationProcesses(grouped, new Set(open)).map(item => item.id);

describe("Conversation process folding by input groups", () => {
  // Execution can stop before the final record read completes. The retained answer
  // still owns its row; neither it nor an incomplete turn footer belongs in the fold.
  it("keeps a live answer visible until history can fold just the preceding work", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("tool", "u", call("a", "work", 0, "read")),
    ];
    const answer: ModelLiveBlock = { id: "live", responseId: "final", ordinal: 0, kind: "text", text: "Answer", endedAt: 100 };
    const live = liveTimeline(null, [answer], false, true);
    const waiting = liveTimeline(live, [], true, false);
    const pending = project(path, waiting.active, waiting.visible);
    expect(ids(pending)).toEqual(["u", "tool", "live"]);
    path.push(node("record", "tool", text("a", "final", 0, "Answer", { completion })));
    const saved = liveTimeline(waiting, [], false, false);
    const final = project(path, saved.active, saved.visible);
    expect(ids(final)).toEqual(["u", "conversation-process:final", "record", "turn-metrics:u"]);
    expect(timelineKey(final.items.find(item => item.id === "record")!)).toBe(timelineKey(answer));
    // Anchor the visible reply rather than the disappearing tool, but never
    // scroll an offscreen reply into view just because it finished.
    const settled = visibleConversationProcesses(final, new Set());
    expect(settlingReplyIndex(pending.items, settled, 1, 2)).toBe(2);
    expect(settlingReplyIndex(pending.items, settled, 0, 1)).toBeNull();
  });

  it("never folds a direct live reply into a temporary summary when execution stops", () => {
    const answer: ModelLiveBlock = { id: "live", responseId: "r", ordinal: 0, kind: "text", text: "Answer", endedAt: 100 };
    expect(ids(project([node("u", null, message("a", "Hello"))], false, [answer]))).toEqual(["u", "live"]);
  });

  // A completed final response may contain multiple body blocks interleaved with thinking; retain all body blocks in ordinal order.
  it("Collapses all process items while preserving every body block of the final response, and restores original items above the summary when expanded", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("progress", "u", text("a", "work", 0, "Inspecting")),
      node("tool", "progress", call("a", "work", 1, "read")),
      node("thinking", "tool", thinking("a", "final", 0, "Reasoning")),
      node("part2", "thinking", text("a", "final", 2, "Second", { completion })),
      node("part1", "part2", text("a", "final", 1, "First")),
    ];
    const grouped = project(path);
    expect(ids(grouped)).toEqual(["u", "conversation-process:final", "part1", "part2", "turn-metrics:u"]);
    expect(ids(grouped, [...grouped.owners.values()]))
      .toEqual(["u", "progress", "tool", "thinking", "conversation-process:final", "part1", "part2", "turn-metrics:u"]);
    expect(grouped.items.find(item => item.kind === "conversation-process")).toMatchObject({ tools: [{ name: "read" }], content: ["text", "thinking"] });
    expect(grouped.owners.get(JSON.stringify(["work", 1]))).toBe("conversation-process:final");
    expect(grouped.owners.has(JSON.stringify(["final", 1]))).toBe(false);
  });

  it("summarizes folded content once without including the visible final reply", () => {
    const grouped = project([
      node("u", null, message("a", "Work")),
      node("reason1", "u", thinking("a", "work", 0, "First")),
      node("reason2", "reason1", thinking("a", "work", 1, "Second")),
      node("reply", "reason2", text("a", "final", 0, "Done", { completion })),
    ]);
    expect(grouped.items.find(item => item.kind === "conversation-process"))
      .toMatchObject({ content: ["thinking"], tools: [] });
  });

  // Steer splits presentation without splitting execution measurements.
  it("Supplemental inputs create separate processes while errors and a single turn footer remain visible", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("progress", "u", text("a", "work", 0, "Inspecting")),
      node("steer", "progress", message("a", "Correction", false)),
      node("tool", "steer", call("a", "work2", 0, "read")),
      node("reply", "tool", text("a", "final", 0, "Done", { completion })),
    ];
    const feedback: InlineFeedback[] = [
      { id: "error", afterNodeId: "progress", level: "error", origin: "model", code: "provider_error", message: "HTTP 429" },
    ];
    const grouped = project(path, false, [], feedback);
    expect(ids(grouped)).toEqual(["u", "conversation-process:work", "error", "steer", "conversation-process:final", "reply", "turn-metrics:u"]);
    expect(ids(grouped, [...grouped.owners.values()]))
      .toEqual(["u", "progress", "conversation-process:work", "error", "steer", "tool", "conversation-process:final", "reply", "turn-metrics:u"]);
    expect(grouped.items.find(item => item.id === "conversation-process:work"))
      .toMatchObject({ summary: { errors: 0, warnings: 0, partial: 0, notices: 0, compactions: 0 } });
  });

  // The boundary follows input position, including when the previous response completed before steer arrived.
  it.each([
    { position: "before model content", prefix: [], visible: ["u"] },
    { position: "after thinking", prefix: [
      node("reason", "u", thinking("a", "work", 0)),
    ], visible: ["u", "conversation-process:work"] },
    { position: "after tools", prefix: [
      node("reason", "u", thinking("a", "work", 0)),
      node("tool", "reason", call("a", "work", 1, "read")),
    ], visible: ["u", "conversation-process:work"] },
    { position: "before the reply", prefix: [
      node("reason", "u", thinking("a", "work", 0)),
      node("tool", "reason", call("a", "work", 1, "read")),
      node("final-reason", "tool", thinking("a", "final", 0)),
    ], visible: ["u", "conversation-process:final"] },
    { position: "after the reply", prefix: [
      node("reason", "u", thinking("a", "work", 0)),
      node("tool", "reason", call("a", "work", 1, "read")),
      node("final-reason", "tool", thinking("a", "final", 0)),
      node("reply", "final-reason", text("a", "final", 1, "First answer", { completion })),
    ], visible: ["u", "conversation-process:final", "reply"] },
  ])("Steer $position separates completed groups from the running tail without changing turn scope", ({ prefix, visible }) => {
    const path = [
      node("u", null, message("a", "Work")),
      ...prefix,
      node("steer", prefix.at(-1)?.id ?? "u", message("a", "Correction", false)),
      node("tool2", "steer", call("a", "work2", 0, "read")),
      node("reason2", "tool2", thinking("a", "final2", 0)),
      node("reply2", "reason2", text("a", "final2", 1, "Second answer", { completion })),
    ];
    expect(ids(project(path.slice(0, -1), true))).toEqual([...visible, "steer", "tool2", "reason2"]);
    const settled = project(path);
    expect(ids(settled)).toEqual([...visible, "steer", "conversation-process:final2", "reply2", "turn-metrics:u"]);
    expect(settled.items.filter(item => item.kind === "turn-metrics")).toMatchObject([{ inputId: "u" }]);
    const second = settled.items.find(item => item.id === "conversation-process:final2");
    expect(second).toMatchObject({ tools: [{ id: "tool2" }] });
    expect(ids(settled, ["conversation-process:final2"]))
      .toEqual([...visible, "steer", "tool2", "reason2", "conversation-process:final2", "reply2", "turn-metrics:u"]);
  });

  // Execution turn markers can differ among batched inputs; folding groups all inputs until model content occurs.
  it("Consecutive inputs share one process regardless of sender or startsTurn", () => {
    const path = [
      node("u", null, message("a", "First")),
      node("next", "u", message("a", "Second")),
      node("event", "next", message("a", "Update", false,
        { kind: "event", name: "Schedule", resource: { sessionId: "s", id: "schedule", kind: "example/schedule" } })),
      node("tool", "event", call("a", "work", 0, "read")),
      node("reply", "tool", text("a", "final", 0, "Done", { completion })),
    ];
    expect(ids(project(path))).toEqual(["u", "next", "event", "conversation-process:final", "reply", "turn-metrics:next"]);
  });

  // A later input leaves the execution turn incomplete but must not erase a preceding direct answer or create an empty fold.
  it("Input, direct answer, input remains visible with no process summary", () => {
    const path = [
      node("u", null, message("a", "Hello")),
      node("reply", "u", text("a", "final", 0, "Hello", { completion })),
      node("steer", "reply", message("a", "More", false)),
    ];
    const settled = project(path);
    expect(ids(settled)).toEqual(["u", "reply", "steer", "turn-metrics:u"]);
    expect(settled.items.at(-1)).toMatchObject({ incomplete: true, replyMarkdown: null });
  });

  // Multiple steer deliveries can split one execution turn into more than two independently expandable groups.
  it("Repeated steer preserves each completed reply and each group's tool ownership", () => {
    const path = [
      node("u", null, message("a", "First")),
      node("tool1", "u", call("a", "work1", 0, "read")),
      node("reply1", "tool1", text("a", "final1", 0, "One", { completion })),
      node("steer1", "reply1", message("a", "Second", false)),
      node("tool2", "steer1", call("a", "work2", 0, "write")),
      node("reply2", "tool2", text("a", "final2", 0, "Two", { completion })),
      node("steer2", "reply2", message("a", "Third", false)),
      node("tool3", "steer2", call("a", "work3", 0, "search")),
      node("reply3", "tool3", text("a", "final3", 0, "Three", { completion })),
    ];
    const grouped = project(path);
    expect(ids(grouped)).toEqual([
      "u", "conversation-process:final1", "reply1", "steer1", "conversation-process:final2", "reply2",
      "steer2", "conversation-process:final3", "reply3", "turn-metrics:u",
    ]);
    expect(grouped.owners.get(JSON.stringify(["work1", 0]))).toBe("conversation-process:final1");
    expect(grouped.owners.get(JSON.stringify(["work2", 0]))).toBe("conversation-process:final2");
    expect(grouped.owners.get(JSON.stringify(["work3", 0]))).toBe("conversation-process:final3");
  });

  // A failed last response must not make earlier progress text appear to be a completed reply.
  it("A failed group hides intermediate body text without affecting an earlier group's reply", () => {
    const path = [
      node("u", null, message("a", "First")),
      node("reply1", "u", text("a", "final1", 0, "One", { completion })),
      node("steer", "reply1", message("a", "Second", false)),
      node("progress", "steer", text("a", "progress", 0, "Inspecting", { completion })),
      node("partial", "progress", text("a", "failed", 0, "Partial", { complete: false, completion: {
        ...completion, finishReason: null,
        termination: { reason: "failed", origin: "model", code: "provider_error", message: "Disconnected", retryable: true },
      } })),
    ];
    const feedback: InlineFeedback[] = [
      { id: "earlier-error", afterNodeId: "progress", level: "error", origin: "model", code: "provider_error", message: "HTTP 429" },
    ];
    const grouped = project(path, false, [], feedback);
    expect(ids(grouped)).toEqual(["u", "reply1", "steer", "conversation-process:failed", "response-error:failed", "turn-metrics:u"]);
    expect(ids(grouped, ["conversation-process:failed"]))
      .toEqual(["u", "reply1", "steer", "progress", "earlier-error", "partial", "conversation-process:failed", "response-error:failed", "turn-metrics:u"]);
    expect(grouped.items.at(-1)).toMatchObject({ kind: "turn-metrics", incomplete: true, replyMarkdown: null });
  });

  // Hidden empty thinking still contributes to a response's ordinal count when establishing normal completion.
  it("Filtering empty thinking preserves a completed reply and omits an empty summary", () => {
    const path = [
      node("u", null, message("a", "Hello")),
      node("empty", "u", thinking("a", "final", 0, " ")),
      node("reply", "empty", text("a", "final", 1, "Hello", { completion })),
      node("steer", "reply", message("a", "More", false)),
    ];
    expect(ids(project(path))).toEqual(["u", "reply", "steer", "turn-metrics:u"]);
  });

  // ask_user may wait after process items have already been persisted; completion of one tool or body block does not mean the turn has settled.
  it("Historical turns can collapse, while turns awaiting interaction and their live tools remain visible", () => {
    const path = [
      node("old", null, message("a", "Earlier")),
      node("old-tool", "old", call("a", "old-work", 0, "read")),
      node("old-reply", "old-tool", text("a", "old-final", 0, "Done", { completion })),
      node("u", "old-reply", message("a", "Work")),
      node("progress", "u", text("a", "work", 0, "Need your answer")),
    ];
    const live: ModelLiveBlock = { id: "question", responseId: "work", ordinal: 1, kind: "toolcall",
      name: "ask_user", input: { kind: "structured", value: {} }, draft: null, state: "executing", invocation: null, result: null };
    const grouped = project(path, true, [live]);
    expect(ids(grouped)).toEqual(["old", "conversation-process:old-final", "old-reply", "turn-metrics:old", "u", "progress", "question"]);
    expect(grouped.owners.has(JSON.stringify(["work", 1]))).toBe(false);
  });

  it("Interruption collapses process items and preserves feedback; resuming restores the original stream without presenting partial output as a final reply", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("partial", "u", text("a", "cut", 0, "Partial", { complete: false })),
    ];
    const feedback: InlineFeedback[] = [
      { id: "stopped", afterNodeId: "partial", level: "error", origin: "model", code: "interrupted", message: "Stopped" },
    ];
    const stopped = project(path, false, [], feedback);
    expect(ids(stopped)).toEqual(["u", "conversation-process:cut", "stopped", "turn-metrics:u"]);
    expect(stopped.items.at(-1)).toMatchObject({ kind: "turn-metrics", incomplete: true, replyMarkdown: null });
    expect(ids(project(path, true, [], feedback))).toEqual(["u", "partial", "stopped"]);
    path.push(node("done", "partial", text("a", "resumed", 0, "Done", { completion })));
    expect(ids(project(path, false, [], feedback))).toEqual(["u", "conversation-process:resumed", "done", "turn-metrics:u"]);
    expect(project(path, false, [], feedback).items.find(item => item.kind === "conversation-process"))
      .toMatchObject({ summary: { errors: 1, notices: 0 } });
  });

  it("A turn containing only compaction retains its independent marker and errors, and the next turn does not absorb it", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("summary", "u", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Context" }, compactedThrough: "u", model: "p/m",
        tokensBefore: 1000, completion }, { source: agentSource("a") })),
    ];
    const feedback: InlineFeedback[] = [
      { id: "error", afterNodeId: "summary", level: "error", origin: "model", code: "provider_error", message: "HTTP 429" },
    ];
    expect(ids(project(path, true, [], feedback))).toEqual(["u", "summary", "error"]);
    expect(ids(project(path, false, [], feedback))).toEqual(["u", "summary", "error"]);
    path.push(node("next", "summary", message("a", "Next")));
    path.push(node("reply", "next", text("a", "final", 0, "Done", { completion })));
    const grouped = project(path, false, [], feedback);
    expect(ids(grouped)).toEqual(["u", "summary", "error", "next", "reply", "turn-metrics:next"]);
  });

  it("A request that fails before producing output keeps its error when a later input gets an answer", () => {
    const path = [
      node("u", null, message("a", "First")),
      node("next", "u", message("a", "Next")),
      node("tool", "next", call("a", "work", 0, "read")),
      node("reply", "tool", text("a", "final", 0, "Done", { completion })),
    ];
    const feedback: InlineFeedback[] = [
      { id: "error", afterNodeId: "u", level: "error", origin: "model", code: "provider_error", message: "HTTP 429" },
    ];
    expect(ids(project(path, false, [], feedback))).toEqual(["u", "error", "next", "conversation-process:final", "reply", "turn-metrics:next"]);
  });

  it("Folds feedback between model blocks, not the error or standalone compaction after the reply", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("tool", "u", call("a", "work", 0, "read")),
      node("before", "tool", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Internal summary" }, compactedThrough: "u",
        model: "p/m", tokensBefore: 1000, completion }, { source: agentSource("a") })),
      node("reply", "before", text("a", "final", 0, "Done", { completion })),
    ];
    const feedback: InlineFeedback[] = [
      { id: "retry", afterNodeId: "tool", level: "error", origin: "model", code: "provider_error", message: "HTTP 429" },
      { id: "error", afterNodeId: "reply", level: "error", origin: "model", code: "execution_failed", message: "Could not save the summary" },
    ];
    const grouped = project(path, false, [], [...feedback, { id: "failed", operation: "compaction", afterNodeId: "reply", status: "failed" }]);
    expect(ids(grouped)).toEqual(["u", "conversation-process:final", "reply", "error", "failed", "turn-metrics:u"]);
    expect(ids(project(path, true, [], [{ id: "manual", operation: "compaction", afterNodeId: "reply", status: "running" }])))
      .toEqual(["u", "conversation-process:final", "reply", "turn-metrics:u"]);
    expect(ids(grouped, ["conversation-process:final"]))
      .toEqual(["u", "tool", "conversation-process:final", "retry", "before", "reply", "error", "failed", "turn-metrics:u"]);
    expect(grouped.items.find(item => item.kind === "conversation-process"))
      .toMatchObject({ summary: { errors: 1, notices: 0, compactions: 1 } });
  });

  it("warns only for saved tool inputs missing an outcome, not live calls or unfinished drafts", () => {
    const input = { kind: "structured" as const, value: {} };
    const call = { id: "call", responseId: "r", ordinal: 0, kind: "toolcall" as const, name: "read", draft: null, input };
    const saved = { ...call, createdAt: "2026-10-01", callId: "c", complete: false, outcome: null };
    expect(processSummary([saved], [])).toMatchObject({ warnings: 1, partial: 0, errors: 0 });
    expect(processSummary([{ ...saved, input: null }, {
      ...call, state: "executing", invocation: null, result: null,
    }], []).warnings).toBe(0);
  });

  // Each folded item counts once by what happened: a failed compaction or tool call is an error, not also a compaction or call.
  it("Summarizes folded items by outcome, counting each item in exactly one category", () => {
    const model = [{ kind: "text" as const, text: "result" }];
    const error = { code: "e", message: "Broken" };
    const path = [
      node("u", null, message("a", "Work")),
      node("failed", "u", call("a", "work", 0, "failed", { outcome: { kind: "failed", data: null, error, model } })),
      node("rejected", "failed", call("a", "work", 1, "rejected", { outcome: { kind: "rejected", data: null, error, model } })),
      node("unknown", "rejected", call("a", "work", 2, "unknown", { outcome: { kind: "unknown", data: null, message: "Lost", model } })),
      node("partial", "unknown", call("a", "work", 3, "partial", { outcome: { kind: "partial", data: null, message: "Some", model } })),
      node("cancelled", "partial", call("a", "work", 4, "cancelled", { outcome: { kind: "cancelled", data: null, message: "Stopped", model } })),
      node("ok", "cancelled", call("a", "work", 5, "ok")),
      node("compacted", "ok", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Context" }, compactedThrough: "u", model: "p/m",
        tokensBefore: 1000, completion }, { source: agentSource("a") })),
      node("reply", "compacted", text("a", "final", 0, "Done", { completion })),
    ];
    const feedback: InlineFeedback[] = [
      { id: "error", afterNodeId: "failed", level: "error", origin: "model", code: "provider_error", message: "HTTP 429" },
      { id: "warning", afterNodeId: "failed", level: "warning", origin: "model", code: "websocket_transport", message: "Using HTTP" },
      { id: "info", afterNodeId: "rejected", level: "info", origin: "software", code: "info", message: "Noted" },
    ];
    const maintenance: ConversationFeedback[] = [
      { id: "pruning-fallback", operation: "pruning", afterNodeId: "unknown", status: "fallback" },
      { id: "compaction-failed", operation: "compaction", afterNodeId: "unknown", status: "failed" },
      { id: "compaction-cancelled", operation: "compaction", afterNodeId: "partial", status: "cancelled" },
    ];
    expect(project(path, false, [], [...feedback, ...maintenance]).items.find(item => item.kind === "conversation-process"))
      .toMatchObject({ summary: { errors: 5, warnings: 2, partial: 1, notices: 2, compactions: 1 } });
  });

  // A direct answer has nothing to hide, while a thinking-only completion has no final body; neither may generate fabricated output.
  it("Direct answers omit empty summaries; without a final body, the summary still opens the actual process", () => {
    const direct = [node("u", null, message("a", "Hello")), node("reply", "u", text("a", "final", 0, "Hello", { completion }))];
    expect(ids(project(direct))).toEqual(["u", "reply", "turn-metrics:u"]);
    const reasoning = [direct[0]!, node("thinking", "u", thinking("a", "final", 0, "Reasoning", { completion }))];
    const grouped = project(reasoning);
    expect(ids(grouped)).toEqual(["u", "conversation-process:final", "turn-metrics:u"]);
    expect(ids(grouped, [...grouped.owners.values()])).toEqual(["u", "thinking", "conversation-process:final", "turn-metrics:u"]);
  });
});

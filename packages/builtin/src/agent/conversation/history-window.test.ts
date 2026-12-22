import { describe, expect, it } from "vitest";
import { ContextCheckpoint } from "@asterism-app/builtin-api/contracts";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records";
import { nodeView } from "@asterism-app/runtime/session/view";
import { agentSource, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes";
import type { MaintenanceActivity } from "../feedback";
import { retainedStart } from "../context-projection";
import { ConversationHistoryWindow } from "./history-window";
import { savedTimeline, withLive } from "./timeline";
import { groupConversationProcesses, visibleConversationProcesses } from "./conversation-process";

const completion = { finishReason: "stop", rawFinishReason: null, providerResponseId: null, usage: null } as const;
const summary = (compactedThrough: string) => event(ContextCheckpoint.id, { content: { kind: "summary", text: "Internal handoff" }, compactedThrough,
  model: "p/m", tokensBefore: 1000, completion }, { source: agentSource("a") });
const snapshot = (path: ReturnType<typeof node>[]) => sessionSnapshot(nodeView("s", "", path, path.at(-1)?.id ?? null));
function project(path: ReturnType<typeof node>[], window: ConversationHistoryWindow, maintenance: readonly MaintenanceActivity[] = []) {
  const view = snapshot(path);
  const latest = view.records.last(ContextCheckpoint, { scope: "timeline", source: "a" });
  const index = view.records.index({ scope: "timeline" });
  const range = window.observe(index, latest?.status === "known"
    ? { checkpointId: latest.record.id, startId: index[retainedStart(index, latest)]!.id } : null);
  return savedTimeline(view.records.all({ scope: "timeline" }), "a", false, [], { ...range, maintenance });
}
const ids = (saved: ReturnType<typeof project>) => withLive(saved, []).map(item => item.id);

describe("Conversation reading range after compaction", () => {
  // The summary's logical position predates its saved event, and neither belongs at an arbitrary chunk start.
  it("loads the summary only on reaching the retained start while keeping its distant occurrence in chronological order", () => {
    const path = Array.from({ length: 350 }, (_, index) => node(String(index), index ? String(index - 1) : null, message("a", "Input")));
    path.push(node("summary", "349", summary("99")));
    const window = new ConversationHistoryWindow("a");
    const index = snapshot(path).records.index({ scope: "timeline" });
    const first = project(path, window);
    expect(first.items.some(item => item.kind === "checkpoint-boundary")).toBe(false);
    expect(ids(first).at(-1)).toBe("summary");
    expect(window.observe(index, null).earlier).toBe(true);

    while (window.observe(index, null).earlier) {
      expect(project(path, window).items.some(item => item.kind === "checkpoint-boundary")).toBe(false);
      window.loadEarlier(index);
    }
    const expanded = project(path, window);
    expect(expanded.items[0]).toEqual({ kind: "checkpoint-boundary", id: "checkpoint-boundary:summary", checkpoint: { kind: "summary", text: "Internal handoff" } });
    expect(ids(expanded).slice(0, 2)).toEqual(["checkpoint-boundary:summary", "100"]);
    expect(ids(expanded)).not.toContain("99");
    expect(ids(expanded).at(-1)).toBe("summary");
  });

  it("expands a fork without moving the original reader or losing its checkpoint boundary", () => {
    const path = Array.from({ length: 350 }, (_, index) => node(String(index), index ? String(index - 1) : null, message("a", "Input")));
    path.push(node("summary", "349", summary("99")));
    const window = new ConversationHistoryWindow("a");
    project(path, window);
    const index = snapshot(path).records.index({ scope: "timeline" });
    const range = window.observe(index, null);
    expect(range.earlier).toBe(true);
    const fork = window.fork();
    while (fork.observe(index, null).earlier) fork.expand(index);
    expect(fork.observe(index, null)).toMatchObject({ from: "100", earlier: false });
    expect(window.observe(index, null)).toEqual(range);
  });

  it("locates targets before the retained start immediately as before-boundary and teleports to retained history in O(1)", () => {
    const path = Array.from({ length: 350 }, (_, index) => node(String(index), index ? String(index - 1) : null, message("a", "Input")));
    path.push(node("summary", "349", summary("99")));
    const window = new ConversationHistoryWindow("a");
    project(path, window);
    const index = snapshot(path).records.index({ scope: "timeline" });

    expect(window.locate(index, "50")).toBe("before-boundary");
    expect(window.locate(index, "missing")).toBe("missing");
    expect(window.locate(index, "345")).toBe("inside");
    expect(window.locate(index, "105")).toBe("teleported");
    const afterTeleport = window.observe(index, null);
    expect(afterTeleport.from).toBe("100");
    expect(afterTeleport.earlier).toBe(false);
    expect(afterTeleport.later).toBe(true);
  });

  // Loading older pages must stop at the retained boundary, and incoming records must not slide an existing reading window.
  it("keeps an open reading window fixed while fresh windows page back only as far as the checkpoint boundary", () => {
    const path = Array.from({ length: 250 }, (_, index) => node(String(index), index ? String(index - 1) : null, message("a", "Input")));
    path.push(node("summary", "249", summary("199")));
    const window = new ConversationHistoryWindow("a");
    project(path, window);
    expect(window.observe(snapshot(path).records.index({ scope: "timeline" }), null)).toMatchObject({ from: "200", earlier: false });
    for (let index = 250; index < 450; index++) path.push(node(String(index), path.at(-1)!.id, message("a", "New input")));
    project(path, window);
    const index = snapshot(path).records.index({ scope: "timeline" });
    expect(window.observe(index, null)).toMatchObject({ from: "200", earlier: false });
    const reopened = new ConversationHistoryWindow("a");
    project(path, reopened);
    expect(reopened.observe(index, null).earlier).toBe(true);
    while (reopened.observe(index, null).earlier) reopened.expand(index);
    expect(reopened.observe(index, null).from).toBe("200");
  });
  // Compaction events usually follow recent replies; trimming at the event would remove replies, while trimming at user input would miss valid retention points within a turn.
  it("Reloading trims at the retained start, preserves mid-turn content and the final reply, and removes earlier turns' measurements and navigation messages together", () => {
    const path = [
      node("old", null, message("a", "Earlier")),
      node("old-reply", "old", text("a", "old", 0, "Old reply", { completion })),
      node("u", "old-reply", message("a", "Work")),
      node("earlier", "u", call("a", "first", 0, "read")),
      node("kept", "earlier", call("a", "second", 0, "read")),
      node("reply", "kept", text("a", "final", 0, "Final reply", { completion })),
      node("summary", "reply", summary("earlier")),
    ];
    const saved = project(path, new ConversationHistoryWindow("a"));
    expect(ids(saved)).toEqual(["checkpoint-boundary:summary", "kept", "reply", "summary", "turn-metrics:u"]);
    const grouped = groupConversationProcesses(withLive(saved, []), false);
    expect(visibleConversationProcesses(grouped, new Set()).map(item => item.id))
      .toEqual(["checkpoint-boundary:summary", "conversation-process:final", "reply", "summary", "turn-metrics:u"]);
    expect(visibleConversationProcesses(grouped, new Set(["conversation-process:final"])).map(item => item.id))
      .toEqual(["checkpoint-boundary:summary", "kept", "conversation-process:final", "reply", "summary", "turn-metrics:u"]);
  });

  // Completion is a fact of the full response, even when the reading window omits its initial blocks.
  it("A window starting inside the final response preserves its remaining body without creating a process", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("reason", "u", thinking("a", "final", 0)),
      node("part1", "reason", text("a", "final", 1, "First")),
      node("part2", "part1", text("a", "final", 2, "Second", { completion })),
    ];
    const saved = savedTimeline(snapshot(path).records.all({ scope: "timeline" }), "a", false, [], { from: "part1" });
    const grouped = groupConversationProcesses(withLive(saved, []), false);
    expect(visibleConversationProcesses(grouped, new Set()).map(item => item.id)).toEqual(["part1", "part2", "turn-metrics:u"]);
  });

  // A new summary must not abruptly remove earlier content from an open view; reusing the same in-memory reading window preserves its boundary, and only a new window adopts the latest summary.
  it("The current reading session retains its old range and adds a compaction marker; reloading starts at the latest retention boundary", () => {
    const path = [node("u", null, message("a", "Work")), node("reply", "u", text("a", "final", 0, "Done", { completion }))];
    const window = new ConversationHistoryWindow("a");
    project(path, window);
    path.push(node("summary", "reply", summary("u")));
    expect(ids(project(path, window))).toEqual(["u", "reply", "summary", "turn-metrics:u"]);
    expect(project(path, window).items.find(item => item.id === "summary")).toMatchObject({ kind: "maintenance", operation: "compaction", status: "completed" });
    const reloaded = new ConversationHistoryWindow("a");
    expect(ids(project(path, reloaded))).toEqual(["checkpoint-boundary:summary", "reply", "summary", "turn-metrics:u"]);
    path.push(node("next", "summary", message("a", "Next")));
    path.push(node("next-reply", "next", text("a", "next", 0, "Next reply", { completion })));
    path.push(node("summary2", "next-reply", summary("summary")));
    expect(ids(project(path, reloaded))).toEqual(["checkpoint-boundary:summary", "reply", "summary", "turn-metrics:u", "next", "next-reply", "summary2", "turn-metrics:next"]);
    expect(ids(project(path, new ConversationHistoryWindow("a")))).toEqual(["checkpoint-boundary:summary2", "next", "next-reply", "summary2", "turn-metrics:next"]);
  });

  // History navigation switches the actual path; the previous branch's checkpoint boundary must not keep trimming content after rewinding.
  it("Rewinding and switching branches select the boundary from the target path; other agents' summaries do not change this agent's reading range", () => {
    const shared = [node("u", null, message("a", "Work")), node("reply", "u", text("a", "r", 0, "Done", { completion }))];
    const branch = [...shared, node("summary", "reply", summary("u"))];
    const window = new ConversationHistoryWindow("a");
    expect(ids(project(branch, window))[0]).toBe("checkpoint-boundary:summary");
    expect(ids(project(shared, window))).toEqual(["u", "reply", "turn-metrics:u"]);
    const other = [...shared, node("other", "reply", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Other" }, compactedThrough: "u", model: "p/m",
      tokensBefore: 1000, completion }, { source: agentSource("b") }))];
    expect(ids(project(other, window))).toEqual(["u", "reply", "turn-metrics:u"]);
    expect(ids(project(branch, window))[0]).toBe("checkpoint-boundary:summary");
  });

  it("Adopts the checkpoint boundary and bounded tail window when transitioning from an empty path to a compacted branch", () => {
    const window = new ConversationHistoryWindow("a");
    expect(window.observe([], null)).toMatchObject({ boundary: null, from: undefined, earlier: false, later: false, residentCount: 0 });

    const path = Array.from({ length: 350 }, (_, index) => node(String(index), index ? String(index - 1) : null, message("a", "Input")));
    path.push(node("summary", "349", summary("99")));
    const index = snapshot(path).records.index({ scope: "timeline" });
    const range = window.observe(index, { checkpointId: "summary", startId: "100" });
    expect(range.boundary).toEqual({ checkpointId: "summary", startId: "100" });
    expect(range.earlier).toBe(true);
    expect(range.later).toBe(false);
    expect(range.residentCount).toBeLessThan(250);

    while (window.observe(index, null).earlier) window.loadEarlier(index);
    expect(window.observe(index, null)).toMatchObject({ from: "100", earlier: false });
  });

  // Failure and cancellation have only transient state and produce no successful summary; these states appear at their original positions, and activity outside the branch cannot enter the current conversation.
  it("Only failed and cancelled activities enter history; running compaction belongs to execution status", () => {
    const path = [node("u", null, message("a", "Work"))];
    const maintenance: MaintenanceActivity[] = [
      { id: "failed", operation: "compaction", afterNodeId: "u", status: "failed" },
      { id: "cancelled", operation: "compaction", afterNodeId: "u", status: "cancelled" },
      { id: "running", operation: "compaction", afterNodeId: "u", status: "running" },
      { id: "elsewhere", operation: "compaction", afterNodeId: "other", status: "running" },
    ];
    const saved = project(path, new ConversationHistoryWindow("a"), maintenance);
    expect(ids(saved)).toEqual(["u", "failed", "cancelled"]);
    expect(saved.items.filter(item => item.kind === "maintenance").map(item => item.status)).toEqual(["failed", "cancelled"]);
  });
});

import { describe, expect, it } from "vitest";
import type { Json, ModelLiveBlock } from "@asterism-app/sdk/contracts";
import { activityOf, currentActivity } from "./activity.ts";
import type { ModelBlock as ProcessBlock } from "@asterism-app/sdk/contracts";
import { MemoryTimeline } from "./timeline.ts";
import { emptyOutput, ended } from "./contract.ts";

const source = { model: "test/model", adapter: "test", scope: "test" };
type ToolBlock = Extract<ProcessBlock, { kind: "toolcall" }>;
function tool(responseId: string, ordinal: number, name: string, args: Json,
  outcome: "succeeded" | "failed" | null = "succeeded"): ToolBlock {
  return { responseId, requestParentId: null, ordinal, complete: true, continuation: null, source,
    kind: "toolcall", callId: `${responseId}-${ordinal}`, name, draft: null, input: { kind: "structured", value: args },
    outcome: outcome === null ? null : outcome === "succeeded"
      ? { kind: "succeeded", data: null, model: [] } : { kind: "failed", data: null, error: { code: "x", message: "x" }, model: [] } } as ToolBlock;
}
function thinking(responseId: string, ordinal: number): ProcessBlock {
  return { responseId, requestParentId: null, ordinal, complete: true, continuation: null, source,
    kind: "thinking", text: "…", summary: "" } as ProcessBlock;
}
function text(responseId: string, ordinal: number, value: string): ProcessBlock {
  return { responseId, requestParentId: null, ordinal, complete: true, continuation: null, source, kind: "text", text: value } as ProcessBlock;
}

describe("Subagent activity log", () => {
  it("summarizes the current tool rather than a later steering entry or an earlier invocation", () => {
    const output = emptyOutput();
    output.activity = [
      { kind: "tool", name: "read", implementation: null, subject: "old.ts", state: "succeeded" },
      { kind: "tool", name: "read", implementation: null, subject: "current.ts", state: "running" },
      { kind: "steer", text: "Check the imports too." },
    ];
    expect(currentActivity({ status: { phase: "running", activity: "tool:read" }, output }))
      .toEqual({ activity: "tool:read", subject: "current.ts" });
    expect(currentActivity({ status: { phase: "running", activity: "text" }, output }))
      .toEqual({ activity: "text", subject: null });
    expect(currentActivity({ status: ended("succeeded"), output })).toBeNull();
  });

  // Parallel tool calls finalize in completion order; the log must follow the response's own order.
  it("orders steps by response then ordinal and places steering before the response that received it", () => {
    const blocks = [thinking("r1", 0), tool("r1", 2, "grep", { pattern: "auth" }), tool("r1", 1, "read", { path: "src/a.ts" }, "failed"),
      text("r1", 3, "  Checking\n\n the   imports. "),
      tool("r2", 0, "resource_call", { resource_id: "note", tool: "read", target: null, args: { section: "intro" } })];
    const timeline = new MemoryTimeline("Task", null);
    timeline.input("First");
    for (const block of blocks) {
      if (block.responseId === "r2") timeline.input("Second");
      timeline.append({ ...block, phantom: false });
    }
    expect(activityOf(timeline.history, [], [], false)).toEqual([
      { kind: "steer", text: "First" },
      { kind: "thinking", state: "done" },
      { kind: "tool", name: "read", implementation: null, subject: "src/a.ts", state: "failed" },
      { kind: "tool", name: "grep", implementation: null, subject: "auth", state: "succeeded" },
      { kind: "text", preview: "Checking the imports." },
      { kind: "steer", text: "Second" },
      { kind: "tool", name: "read", implementation: null, subject: "intro", state: "succeeded" },
    ]);
  });

  it("stops completed thinking while later output and tool input remain live", () => {
    const live: ModelLiveBlock[] = [
      { id: "a", responseId: "r1", ordinal: 0, kind: "thinking", text: "Checking", startedAt: 100, endedAt: 200 },
      { id: "b", responseId: "r1", ordinal: 1, kind: "text", text: "Reading the file.", endedAt: null },
      { id: "c", responseId: "r1", ordinal: 2, kind: "toolcall", name: "read", draft: { kind: "structured", text: "" }, input: null,
        state: "input", invocation: null, result: null },
    ];
    expect(activityOf([], live, [], true)).toEqual([
      { kind: "thinking", state: "done" },
      { kind: "text", preview: "Reading the file." },
      { kind: "tool", name: "read", implementation: null, subject: null, state: "running" },
    ]);
  });

  // A live block that has also been finalized must appear once, with its final state; text not yet streamed has no step.
  it("adds only unfinalized live steps and marks a finalized call without outcome as cancelled", () => {
    const input = { kind: "freeform" as const, text: "directory exec\ntimeout 10\n--\nls" };
    const live: ModelLiveBlock[] = [
      { id: "a", responseId: "r1", ordinal: 0, kind: "toolcall", name: "resource_call_text", draft: null, input,
        state: "executing", invocation: null, result: null },
      { id: "b", responseId: "r1", ordinal: 1, kind: "thinking", text: "", startedAt: 0, endedAt: null },
      { id: "c", responseId: "r1", ordinal: 2, kind: "text", text: "Report", endedAt: null },
      { id: "d", responseId: "r1", ordinal: 3, kind: "text", text: "  ", endedAt: null },
    ];
    const timeline = new MemoryTimeline("Task", null);
    timeline.append({ ...tool("r1", 0, "resource_call_text", null, null), input, phantom: false });
    timeline.input("Late");
    expect(activityOf(timeline.history, live, [], false)).toEqual([
      { kind: "tool", name: "exec", implementation: null, subject: "ls", state: "cancelled" },
      { kind: "steer", text: "Late" },
      { kind: "thinking", state: "running" },
      { kind: "text", preview: "Report" },
    ]);
  });

  it("keeps consecutive maintenance steps in execution order after steering at the same block boundary", () => {
    const timeline = new MemoryTimeline("Task", null);
    timeline.append({ ...tool("r1", 0, "read", { path: "a.ts" }), phantom: false });
    timeline.input("Focus on errors");
    const meta = { tokensBefore: 40000, model: "p/m", completion: { finishReason: "stop", rawFinishReason: null, providerResponseId: null, usage: null } };
    timeline.maintain({ ...meta, type: "pruning", reasons: {} });
    timeline.maintain({ ...meta, type: "compaction", compactedThrough: timeline.history[1]!.id, content: { kind: "summary", text: "Earlier" } });
    timeline.append({ ...text("r2", 0, "Done."), phantom: false });
    expect(activityOf(timeline.history, [], [{ at: timeline.history.length, kind: "compaction", state: "failed" }], false)).toEqual([
      { kind: "tool", name: "read", implementation: null, subject: "a.ts", state: "succeeded" },
      { kind: "steer", text: "Focus on errors" },
      { kind: "pruning", state: "done" },
      { kind: "compaction", state: "done" },
      { kind: "text", preview: "Done." },
      { kind: "compaction", state: "failed" },
    ]);
  });
});

it("distinguishes a pending submission from an interrupted submission with unknown effects", () => {
  const timeline = new MemoryTimeline("Task", null);
  timeline.beginTool({ ...tool("r", 0, "read", {}, null), complete: false, phantom: false });
  expect(activityOf(timeline.history, [], [], true)).toMatchObject([{ state: "running" }]);
  expect(activityOf(timeline.history, [], [], false)).toMatchObject([{ state: "unknown" }]);
});

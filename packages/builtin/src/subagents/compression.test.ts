import { describe, expect, it } from "vitest";
import type { ModelItem } from "@asterism-app/sdk/contracts";
import { activeSubagentMessages, estimateSubagentContext, planSubagentCompression, type SubagentContextState } from "./compression.ts";

const input = (text: string): ModelItem[] => [{ kind: "input", parts: [{ kind: "text", text }] }];
const context = (text: string): ModelItem[] => [{ kind: "context", parts: [{ kind: "text", text }] }];
const toolTurn = (callId: string, name: string, resultText: string): ModelItem[] => [
  { kind: "output", scope: "test", adapter: "test", parts: [{ kind: "toolcall", callId, name, input: { kind: "structured", value: { ok: true } }, continuation: null }] },
  { kind: "result", callId, name, outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: resultText }] } },
];

describe("Subagent context compression planning", () => {
  it("uses reported input plus appended groups and falls back to full estimation after compression resets the anchor", () => {
    const state: SubagentContextState = {
      groups: [input("Initial task"), toolTurn("c1", "read", "x".repeat(4_000))],
      summary: null,
      anchor: { input: 50_000, afterGroupCount: 1 },
    };
    const anchored = estimateSubagentContext(state, 500);
    expect(anchored).toBeGreaterThan(51_000);
    expect(anchored).toBeLessThan(51_500);

    state.summary = "Compact checkpoint";
    state.groups = state.groups.slice(1);
    state.anchor = null;
    const reset = estimateSubagentContext(state, 500);
    expect(reset).toBeGreaterThan(1_500);
    expect(reset).toBeLessThan(2_000);
  });

  it("retains recent atomic tool turns verbatim and carries previousSummary forward without resummarizing old summary items", () => {
    const oldTurn = toolTurn("c1", "read", "old-".repeat(2_000));
    const recentTurn = toolTurn("c2", "read", "recent-".repeat(12_000));
    const state: SubagentContextState = {
      groups: [input("Task"), oldTurn, recentTurn],
      summary: "Previous summary",
      anchor: null,
    };
    const plan = planSubagentCompression(state)!;
    expect(plan.keptFrom).toBe(2);
    expect(plan.previousSummary).toBe("Previous summary");
    expect(plan.messages).toEqual([...input("Task"), ...oldTurn]);
    expect(activeSubagentMessages({ groups: state.groups.slice(plan.keptFrom), summary: "Merged summary" }))
      .toEqual([
        { kind: "context", parts: [{ kind: "text", text: expect.stringContaining("<summary>\nMerged summary\n</summary>") }] },
        ...recentTurn,
      ]);
  });

  it("summarizes an oversized initial background context while retaining the task input verbatim, and skips tiny or single-group inputs", () => {
    const hugeContext = context("b".repeat(100_000));
    const task = input("Analyze the findings.");
    const plan = planSubagentCompression({ groups: [hugeContext, task], summary: null });
    expect(plan).toEqual({ keptFrom: 1, messages: hugeContext });

    expect(planSubagentCompression({ groups: [context("short"), task], summary: null })).toBeNull();
    expect(planSubagentCompression({ groups: [input("x".repeat(100_000))], summary: null })).toBeNull();
  });
});

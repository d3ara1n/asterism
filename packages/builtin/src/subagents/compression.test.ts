import { describe, expect, it } from "vitest";
import type { ModelItem } from "@asterism-app/sdk/contracts";
import { activeSubagentMessages, appendSubagentResponse, estimateSubagentContext, planSubagentCompression,
  shakeSubagentContext, type SubagentContextState } from "./compression.ts";

const input = (text: string) => ({ items: [{ kind: "input", parts: [{ kind: "text", text }] }] satisfies ModelItem[] });
const context = (text: string) => ({ items: [{ kind: "context", parts: [{ kind: "text", text }] }] satisfies ModelItem[] });
const toolTurn = (callId: string, name: string, resultText: string): ModelItem[] => [
  { kind: "output", scope: "test", adapter: "test", parts: [{ kind: "toolcall", callId, name, input: { kind: "structured", value: { ok: true } }, continuation: null }] },
  { kind: "result", callId, name, outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: resultText }] } },
];

describe("Subagent context compression planning", () => {
  it("distinguishes reused provider call IDs across responses and keeps original results out of subsequent reviews only when selected", () => {
    const state: SubagentContextState = { groups: [], checkpoint: null, nativeTokens: 0, anchor: { input: 50000, afterGroupCount: 0 } };
    for (const responseId of ["first", "second"]) {
      appendSubagentResponse(state, [{
        kind: "toolcall", name: "read", callId: "same", ordinal: 0, responseId, requestParentId: null, phantom: false,
        complete: true, input: { kind: "structured", value: {} }, draft: null, continuation: null,
        source: { model: "p/m", scope: "test", adapter: "test" },
        outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: responseId }] },
      }], new Set());
    }
    const targets = new Set<string>();
    const before = activeSubagentMessages(state);
    activeSubagentMessages(state, targets);
    expect(targets).toEqual(new Set(["first:0", "second:0"]));
    shakeSubagentContext(state, {});
    expect(estimateSubagentContext(state, 0)).toBeGreaterThan(50000);
    shakeSubagentContext(state, { "first:0": "Superseded" });
    const after = activeSubagentMessages(state);
    expect(after[0]).toMatchObject({ kind: "output", parts: [{ kind: "text", text: expect.stringContaining("Superseded") }] });
    expect(after.slice(1)).toEqual(before.slice(2));
    expect(estimateSubagentContext(state, 0)).toBeLessThan(1000);
    const next = new Set<string>();
    activeSubagentMessages(state, next);
    expect(next).toEqual(new Set(["second:0"]));
  });

  it("uses reported input plus appended groups and falls back to full estimation after compression resets the anchor", () => {
    const state: SubagentContextState = {
      groups: [input("Initial task"), { items: toolTurn("c1", "read", "x".repeat(4_000)) }],
      checkpoint: null, nativeTokens: 0,
      anchor: { input: 50_000, afterGroupCount: 1 },
    };
    const anchored = estimateSubagentContext(state, 500);
    expect(anchored).toBeGreaterThan(51_000);
    expect(anchored).toBeLessThan(51_500);

    state.checkpoint = { kind: "summary", text: "Compact checkpoint" };
    state.groups = state.groups.slice(1);
    state.anchor = null;
    const reset = estimateSubagentContext(state, 500);
    expect(reset).toBeGreaterThan(1_500);
    expect(reset).toBeLessThan(2_000);
  });

  it("retains recent atomic tool turns verbatim and replaces the previous summary", () => {
    const oldTurn = toolTurn("c1", "read", "old-".repeat(2_000));
    const recentTurn = toolTurn("c2", "read", "recent-".repeat(12_000));
    const state: SubagentContextState = {
      groups: [input("Task"), { items: oldTurn }, { items: recentTurn }],
      checkpoint: { kind: "summary", text: "Previous summary" }, nativeTokens: 0,
      anchor: null,
    };
    const plan = planSubagentCompression(state)!;
    expect(plan.keptFrom).toBe(2);
    expect(activeSubagentMessages({ groups: state.groups.slice(plan.keptFrom), checkpoint: { kind: "summary", text: "Merged summary" } }))
      .toEqual([
        { kind: "context", parts: [{ kind: "text", text: expect.stringContaining("<summary>\nMerged summary\n</summary>") }] },
        ...recentTurn,
      ]);
  });

  it("summarizes an oversized initial background context while retaining the task input verbatim, and skips tiny or single-group inputs", () => {
    const hugeContext = context("b".repeat(100_000));
    const task = input("Analyze the findings.");
    const plan = planSubagentCompression({ groups: [hugeContext, task] });
    expect(plan?.keptFrom).toBe(1);

    expect(planSubagentCompression({ groups: [context("short"), task] })).toBeNull();
    expect(planSubagentCompression({ groups: [input("x".repeat(100_000))] })).toBeNull();
  });
});

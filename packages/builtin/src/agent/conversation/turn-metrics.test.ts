import { describe, expect, it } from "vitest";
import type { ModelCompletion } from "@asterism-app/sdk/contracts";
import { ContextCheckpoint } from "@asterism-app/builtin-api/contracts";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records";
import { nodeView } from "@asterism-app/runtime/session/view";
import { agentSource, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes";
import { tokensPerSecond } from "../diagnostics/performance";
import { turnMetrics } from "./turn-metrics";

const completion = (input: number, output: number, cacheRead: number, durationMs: number) => ({
  finishReason: "stop", rawFinishReason: null, providerResponseId: null,
  usage: { input, output, cacheRead, cacheWrite: 0, reasoning: 0, total: input + output },
  timing: { startedAt: "2026-01-01T00:00:00.000Z", endedAt: "2026-01-01T00:00:02.000Z",
    durationMs, firstOutputMs: 100, firstTextMs: 100, firstReasoningMs: null, lastOutputMs: durationMs - 100, transport: "http", outputChunks: 2, outcome: "completed" },
} satisfies ModelCompletion);
const records = (path: ReturnType<typeof node>[]) => sessionSnapshot(nodeView("s", "", path, path.at(-1)?.id ?? null)).records.all({ scope: "timeline" });

describe("Per-turn conversation measurements", () => {
  // Independent messages in the same batch and steer messages between requests belong to one turn; only follow starts the next turn.
  it("Consecutive input and interjections do not create empty turns or split request measurements", () => {
    const path = [
      node("u1", null, message("a", "First")),
      node("u2", "u1", message("a", "Second", false)),
      node("failed", "u2", call("a", "r1", 0, "c1", { outcome: {
        kind: "failed", data: null, model: [{ kind: "text", text: "Missing file" }], error: { code: "missing", message: "Missing file" },
      } })),
      node("r1", "failed", call("a", "r1", 1, "c2", { completion: { ...completion(100, 20, 50, 2000), finishReason: "tool-calls" } })),
      node("steer", "r1", message("a", "Correction", false)),
      node("r2", "steer", text("a", "r2", 0, "Done", { completion: completion(200, 30, 100, 1000) })),
      node("follow1", "r2", message("a", "Next")),
      node("follow2", "follow1", message("a", "More", false)),
      node("r3", "follow2", text("a", "r3", 0, "Next answer", { completion: completion(300, 40, 200, 1000) })),
    ];
    expect(turnMetrics(records(path), "a")).toMatchObject([
      { inputId: "u1", nextInputId: "follow1", incomplete: false, metrics: { count: 2, toolCalls: 2, usage: { input: { value: 300 } } } },
      { inputId: "follow1", nextInputId: null, incomplete: false, metrics: { count: 1, toolCalls: 0 } },
    ]);
  });

  // This turn starts at this agent's latest turn-opening input; earlier turns, other agents' messages, and auxiliary compaction cannot change its range or affect weighting.
  it("Calculates hit rate and throughput from totals across requests in the same turn, including requests after resuming", () => {
    const path = [
      node("old-user", null, message("a", "Old")),
      node("old-response", "old-user", text("a", "old", 0, "Old answer", { completion: completion(9000, 9000, 9000, 1000) })),
      node("u", "old-response", message("a", "Current")),
      node("r1", "u", text("a", "r1", 0, "First response", { completion: completion(100, 20, 50, 2000) })),
      node("other-input", "r1", message("b", "Another agent")),
      node("compaction", "other-input", event(ContextCheckpoint.id, { content: { kind: "summary", text: "S" }, compactedThrough: "u", model: "p/m", tokensBefore: 1000,
        completion: completion(999, 999, 0, 1000) }, { source: agentSource("a") })),
      node("r2", "compaction", text("a", "r2", 0, "Continued", { completion: completion(300, 80, 270, 1000) })),
    ];
    const turns = turnMetrics(records(path), "a");
    expect(turns.map(turn => turn.inputId)).toEqual(["old-user", "u"]);
    const metrics = turns[1]!.metrics;
    expect(metrics.count).toBe(2);
    expect(metrics.cache).toEqual({ read: 320, input: 400, write: 0, count: 2 });
    expect(metrics.usage.input).toEqual({ value: 400, count: 2 });
    expect(metrics.usage.output).toEqual({ value: 100, count: 2 });
    expect(tokensPerSecond(metrics.performance.rates.output)).toBeCloseTo(100 / 3);
  });

  // Cache writes are drawn as a share of the same input total; summing writes from only some requests would understate that share.
  it("Reports cache writes only when every request counted for the hit rate reports them", () => {
    const withWrite = (write: number | null) => { const value = completion(100, 10, 40, 1000); return { ...value, usage: { ...value.usage, cacheWrite: write } }; };
    const turn = (writes: (number | null)[]) => turnMetrics(records([
      node("u", null, message("a", "Work")),
      ...writes.map((write, index) => node(`r${index}`, index ? `r${index - 1}` : "u", text("a", `r${index}`, 0, "Step", { completion: withWrite(write) }))),
    ]), "a")[0]!.metrics.cache;
    expect(turn([30, 20])).toEqual({ read: 80, input: 200, write: 50, count: 2 });
    expect(turn([30, null])).toEqual({ read: 80, input: 200, write: null, count: 2 });
  });

  // Incomplete requests may lack usage; the known portion must indicate how many requests it covers, without treating missing values as zero.
  it("Interrupted requests without usage do not produce zero rates; resuming aggregates only actually reported data", () => {
    const path = [
      node("u", null, message("a", "Work")),
      node("partial", "u", text("a", "interrupted", 0, "Partial", { complete: false })),
    ];
    const interruptedTurn = turnMetrics(records(path), "a")[0]!;
    expect(interruptedTurn.incomplete).toBe(true);
    expect(interruptedTurn.replyMarkdown).toBeNull();
    expect(interruptedTurn.replyCreatedAt).toBeNull();
    const interrupted = interruptedTurn.metrics;
    expect(interrupted.cache).toBeNull();
    expect(interrupted.usage.output).toEqual({ value: null, count: 0 });
    expect(tokensPerSecond(interrupted.performance.rates.output)).toBeNull();
    path.push(node("resumed", "partial", text("a", "resumed", 0, "Done", { completion: completion(100, 20, 50, 2000) })));
    const resumedTurn = turnMetrics(records(path), "a")[0]!;
    expect(resumedTurn.incomplete).toBe(false);
    expect(resumedTurn.replyMarkdown).toBe("Done");
    const resumed = resumedTurn.metrics;
    expect(resumed.count).toBe(2);
    expect(resumed.usage.output).toEqual({ value: 20, count: 1 });
    expect(resumed.cache?.count).toBe(1);
    expect(tokensPerSecond(resumed.performance.rates.output)).toBe(10);
  });

  // Copy the final response in ordinal order and timestamp its terminal record, not a later lower-ordinal block, another agent, or the next turn.
  it("Final replies preserve Markdown and terminal timestamps in their own historical turns", () => {
    const first = "# 结果\n\n- **已修复**";
    const second = "```ts\nconst ready = true;\n```\n";
    const path = [
      node("u1", null, message("a", "User question")),
      node("progress", "u1", text("a", "work", 0, "Let me inspect the file.")),
      node("tool", "progress", call("a", "work", 1, "Tool output")),
      node("reasoning", "tool", thinking("a", "final", 0, "Private reasoning")),
      node("second", "reasoning", text("a", "final", 2, second, { completion: completion(100, 20, 50, 2000) }), "2026-10-10T10:01:02Z"),
      node("first", "second", text("a", "final", 1, first), "2026-10-10T10:01:01Z"),
      node("other", "first", text("b", "other", 0, "Other agent"), "2026-10-10T10:02:00Z"),
      node("u2", "other", message("a", "Next question")),
      node("next", "u2", text("a", "next", 0, "Next answer", { completion: completion(100, 20, 50, 2000) }), "2026-10-10T10:03:00Z"),
    ];
    expect(turnMetrics(records(path), "a").map(turn => ({ text: turn.replyMarkdown, at: turn.replyCreatedAt })))
      .toEqual([
        { text: `${first}\n\n${second}`, at: "2026-10-10T10:01:02Z" },
        { text: "Next answer", at: "2026-10-10T10:03:00Z" },
      ]);
  });

  // Without a final body, do not fall back to copying earlier intermediate text; tool results and thinking cannot substitute for a reply.
  it.each([
    ["tool response", call("a", "last", 0, "Tool output", { completion: { ...completion(100, 20, 50, 2000), finishReason: "tool-calls" } })],
    ["reasoning-only response", thinking("a", "last", 0, "Reasoning", { completion: completion(100, 20, 50, 2000) })],
    ["blank body", text("a", "last", 0, " \n", { completion: completion(100, 20, 50, 2000) })],
  ])("%s provides no copyable content", (_label, last) => {
    const path = [
      node("u", null, message("a", "Question")),
      node("earlier", "u", text("a", "earlier", 0, "Earlier response", { completion: completion(100, 20, 50, 2000) })),
      node("last", "earlier", last),
    ];
    expect(turnMetrics(records(path), "a")[0]).toMatchObject({ replyMarkdown: null, replyCreatedAt: null });
  });
});

import { expect, it } from "vitest";
import { captureRecall, parsePruning } from "../agent/context-pruning.ts";
import { contextMessages, reviewedSinceCheckpoint } from "../agent/context-projection.ts";
import { projectWork } from "../agent/work-projection.ts";
import { planCompaction } from "../agent/compaction.ts";
import { responseRecorder } from "../agent/timeline.ts";
import { MemoryTimeline } from "./timeline.ts";

const meta = { tokensBefore: 100000, model: "p/m",
  completion: { finishReason: "stop", rawFinishReason: null, providerResponseId: null, usage: null } };

it("keeps an exchange's identity after steering, pruning and a prefix cut, even when provider call IDs repeat", () => {
  const timeline = new MemoryTimeline("Task", null);
  for (const responseId of ["first", "second"]) {
    const record = responseRecorder(timeline);
    const block = {
      kind: "toolcall", name: "read", callId: "same", ordinal: 0, responseId, requestParentId: timeline.tip, phantom: false,
      complete: false, input: { kind: "structured", value: {} }, draft: null, continuation: null,
      source: { model: "p/m", scope: "test", adapter: "test" },
      outcome: null,
    } as const;
    record({ type: "tool.begin", block });
    record({ type: "tool.complete", block: { ...block, complete: true,
      outcome: { kind: "succeeded", data: null, model: [{ kind: "text", text: responseId }] } } });
    if (responseId === "first") timeline.input("Correction");
  }
  const before = timeline.snapshot().context;
  const targets = new Map<string, string>();
  projectWork(before, "session", "run", timeline.turn, null, targets);
  timeline.maintain({ ...meta, type: "pruning", reasons: parsePruning('{"T4":"Incorrect file"}', targets) });
  expect(reviewedSinceCheckpoint(timeline.snapshot().context)).toBe(true);
  timeline.maintain({ ...meta, type: "compaction", compactedThrough: before.path[1]!.id, content: { kind: "summary", text: "Task" } });
  const after = timeline.snapshot().context;
  const messages = contextMessages(after);
  expect(reviewedSinceCheckpoint(after)).toBe(false);
  expect(messages.map(item => item.kind)).toEqual(["context", "input", "output"]);
  expect(captureRecall(after, messages).get("T4")?.block.responseId).toBe("second");
  expect(contextMessages(before).filter(item => item.kind === "result")).toHaveLength(2);
});

it("can replace an oversized standalone background without losing the task or steering", () => {
  const timeline = new MemoryTimeline("Task", "B".repeat(100_000));
  timeline.input("Correction");
  const plan = planCompaction(timeline.snapshot().context)!;
  timeline.maintain({ ...meta, type: "compaction", compactedThrough: plan.compactedThrough, content: { kind: "summary", text: "Background" } });
  expect(contextMessages(timeline.snapshot().context).slice(1)).toMatchObject([
    { kind: "input", parts: [{ text: "Task" }] }, { kind: "input", parts: [{ text: "Correction" }] },
  ]);
});

it("keeps the background outside the task turn in the transformer projection", () => {
  const { context, initialTurn } = new MemoryTimeline("Task", "Background").snapshot();
  const turns: number[] = [];
  projectWork(context, "session", "run", initialTurn(), units => { turns.push(...units.map(unit => unit.turn)); return units; });
  expect(turns).toEqual([0, 2]);
});

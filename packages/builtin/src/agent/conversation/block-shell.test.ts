import { expect, it } from "vitest";
import { blockLine } from "./block-shell";

const block = { id: "r:0", responseId: "r", ordinal: 0 };

it("leaves streaming text and thinking unoutlined", () => {
  expect(blockLine({ ...block, kind: "text", text: "Reply", endedAt: null })).toBeUndefined();
  expect(blockLine({ ...block, kind: "thinking", text: "Reasoning", startedAt: 0, endedAt: null })).toBeUndefined();
});

it("animates a tool outline while its input is forming or ready, not while it executes", () => {
  const tool = { ...block, kind: "toolcall" as const, name: "example", invocation: null, result: null };
  const ready = { ...tool, draft: null, input: { kind: "structured" as const, value: {} } };
  expect(blockLine({ ...tool, state: "input", input: null, draft: { kind: "structured", text: "{" } })).toBe("forming");
  expect(blockLine({ ...ready, state: "ready" })).toBe("forming");
  expect(blockLine({ ...ready, state: "executing" })).toBeUndefined();
});

it("dashes completed thinking excluded from continuation and gives the failing block a red line", () => {
  const createdAt = "2026-01-01";
  expect(blockLine({ ...block, kind: "thinking", text: "Reasoning", createdAt, complete: true, phantom: true })).toBe("phantom");
  expect(blockLine({ ...block, kind: "text", text: "Partial reply", createdAt, complete: false, phantom: true,
    generationFailed: true })).toBe("generation-error");
});

it("leaves a saved tool input unoutlined while it has no outcome if it can still be replayed", () => {
  expect(blockLine({ ...block, kind: "toolcall", callId: "call", name: "example", input: { kind: "structured", value: {} },
    draft: null, outcome: null, createdAt: "2026-01-01", complete: false, phantom: false })).toBeUndefined();
});

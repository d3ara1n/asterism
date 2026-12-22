import { describe, expect, it, vi } from "vitest";
import { modelBlockSchema, type ModelBlock } from "@asterism-app/sdk/contracts";
import type { PartEvent } from "../model/contract.ts";
import { ResponseBuffer } from "./response.ts";

function setup() {
  const nodes: ModelBlock[] = [];
  const events: string[] = [];
  return { nodes, events, response: new ResponseBuffer(
    { responseId: "r", requestParentId: null, source: { model: "p/m", adapter: "test", scope: "s" } },
    (node, type) => { nodes.push(node); events.push(type); },
  ) };
}
const start: PartEvent = { type: "part.start", part: { id: "t", kind: "text" } };
const call: PartEvent = { type: "part.start", part: { id: "c", kind: "toolcall", inputKind: "structured", callId: "c1", name: "read" } };
const completed = { finishReason: "stop", rawFinishReason: null, usage: null, providerResponseId: null, termination: { reason: "completed" } } as const;

describe("Response block state machine", () => {
  // Public record contract: display may select summaries, but persistence must not save summaries as full text or discard the other channel.
  it("full reasoning text and summaries accumulate independently and pass the record schema", () => {
    const { response, nodes } = setup();
    response.accept({ type: "part.start", part: { id: "thought", kind: "thinking" } });
    response.accept({ type: "part.delta", partId: "thought", delta: "Summary", channel: "summary" });
    expect(response.live()[0]).toMatchObject({ text: "Summary" });
    response.accept({ type: "part.delta", partId: "thought", delta: "Full thought" });
    expect(response.live()[0]).toMatchObject({ text: "Full thought" });
    response.accept({ type: "part.end", partId: "thought", continuation: { openai: { reasoningEncryptedContent: "cipher" } } });
    response.seal(completed);
    expect(modelBlockSchema.parse(nodes[0])).toMatchObject({
      kind: "thinking", text: "Full thought", summary: "Summary", continuation: { openai: { reasoningEncryptedContent: "cipher" } },
    });
  });
  it("partial JSON is preview-only; incomplete escapes defer display and cancellation does not save repaired arguments", async () => {
    const { response, nodes } = setup();
    response.accept(call);
    response.accept({ type: "part.delta", partId: "c", delta: '{"target":{"path":"src/comp' });
    const preview = vi.fn(() => ({}));
    await response.preview(preview);
    expect(preview).toHaveBeenLastCalledWith("read", { kind: "structured", value: { target: { path: "src/comp" } } });
    expect(response.live()[0]).toMatchObject({ state: "input", input: null });
    response.accept({ type: "part.delta", partId: "c", delta: 'onent.ts"},"args":{"content":"hello\\nworld\\u4' });
    await response.preview(preview);
    expect(preview).toHaveBeenLastCalledWith("read", { kind: "structured", value: { args: { content: "hello\nworld" }, target: { path: "src/component.ts" } } });
    response.close();
    expect(nodes[0]).toMatchObject({ complete: false, input: null, outcome: null });
  });

  it("interleaved calls retain separate previews and obtain complete arguments from terminal events rather than repaired results", async () => {
    const { response } = setup();
    response.accept(call);
    response.accept({ type: "part.start", part: { id: "other", kind: "toolcall", inputKind: "structured", callId: "other", name: "write" } });
    response.accept({ type: "part.delta", partId: "c", delta: '{"path":"first' });
    response.accept({ type: "part.delta", partId: "other", delta: '{"content":"second' });
    const preview = vi.fn(() => ({}));
    await response.preview(preview);
    expect(preview.mock.calls).toEqual([
      ["read", { kind: "structured", value: { path: "first" } }],
      ["write", { kind: "structured", value: { content: "second" } }],
    ]);
    response.accept({ type: "part.end", partId: "c", input: { kind: "structured", value: { path: "first.txt" } } });
    expect(response.live()[0]).toMatchObject({ state: "ready", input: { kind: "structured", value: { path: "first.txt" } }, draft: null });
  });

  it("keeps JSON-looking freeform deltas as text and never promotes a cancelled draft", async () => {
    const { response, nodes } = setup();
    response.accept({ type: "part.start", part: { id: "c", kind: "toolcall", callId: "c", name: "plain", inputKind: "freeform" } });
    const text = ' {"path":"README.md"}\r\n ';
    response.accept({ type: "part.delta", partId: "c", delta: text });
    const preview = vi.fn(() => ({}));
    await response.preview(preview);
    expect(preview).toHaveBeenCalledWith("plain", { kind: "freeform", text });
    response.close();
    expect(nodes[0]).toMatchObject({ draft: { kind: "freeform", text }, input: null });
  });

  it("tool inputs publish in model order before results arrive and terminal measurements remain on the last input", () => {
    const { response, nodes, events } = setup();
    response.accept(call);
    response.accept({ type: "part.end", partId: "c", input: { kind: "structured", value: {} } });
    response.accept({ type: "part.start", part: { id: "c2", kind: "toolcall", inputKind: "structured", callId: "c2", name: "read" } });
    response.accept({ type: "part.end", partId: "c2", input: { kind: "structured", value: {} } });
    const usage = { input: 5, output: 2, total: 7, reasoning: null, cacheRead: null, cacheWrite: null };
    response.seal({ ...completed, finishReason: "tool-calls", rawFinishReason: "tool_use", usage, providerResponseId: "remote" });
    expect(nodes.map(node => node.ordinal)).toEqual([0, 1]);
    expect(nodes.every(node => node.kind === "toolcall" && node.outcome === null)).toBe(true);
    const [first, last] = response.calls();
    response.settle(last!, { kind: "succeeded", model: [{ kind: "text", text: "null" }], data: null });
    response.settle(first!, { kind: "cancelled", message: "Cancelled.", data: null, model: [{ kind: "text", text: "cancelled: Cancelled." }] });
    response.close();
    response.close();
    expect(nodes.map(node => node.ordinal)).toEqual([0, 1, 1, 0]);
    expect(events).toEqual(["tool.begin", "tool.begin", "tool.complete", "tool.complete"]);
    expect(nodes[1]!.completion).toEqual({
      usage, finishReason: "tool-calls", rawFinishReason: "tool_use", providerResponseId: "remote", termination: { reason: "completed" },
    });
    expect(nodes[0]!.completion).toBeNull();
    expect(nodes.slice(0, 2).reduce((sum, block) => sum + (block.completion?.usage?.total ?? 0), 0)).toBe(7);
  });

  it("text and pending tool inputs publish together, and later outcomes preserve the original tool input", () => {
    const { response, nodes } = setup();
    response.accept(start);
    response.accept({ type: "part.delta", partId: "t", delta: "hello" });
    response.accept({ type: "part.end", partId: "t" });
    expect(nodes).toEqual([]);
    expect(response.live()).toEqual([expect.objectContaining({ kind: "text", text: "hello" })]);
    response.accept(call);
    response.accept({ type: "part.end", partId: "c", input: { kind: "structured", value: {} } });
    response.seal(completed);
    expect(nodes).toEqual([
      expect.objectContaining({ kind: "text", text: "hello", complete: true, completion: null }),
      expect.objectContaining({ kind: "toolcall", input: { kind: "structured", value: {} }, outcome: null }),
    ]);
    expect(response.live()).toEqual([expect.objectContaining({ kind: "toolcall", state: "ready" })]);
    response.start(response.calls()[0]!);
    expect(response.live()[0]).toMatchObject({ state: "executing" });
    response.settle(response.calls()[0]!, { kind: "cancelled", message: "Stopped.", data: null, model: [{ kind: "text", text: "cancelled: Stopped." }] });
    response.close();
    expect(response.live()).toEqual([]);
    expect(nodes).toHaveLength(3);
    expect(nodes[1]).toMatchObject({ kind: "toolcall", complete: false, outcome: null });
    expect(nodes[2]).toMatchObject({ kind: "toolcall", complete: true, outcome: { kind: "cancelled" } });
  });
});

import { projectForAgent } from "./test-projection.ts";
import { describe, expect, it, vi } from "vitest";
import { ContextPruning, ContextCheckpoint, Execution } from "@asterism-app/builtin-api/contracts";
import { projectAgentContext, contextMessages } from "./projection.ts";
import { estimateContext, planCompaction } from "./compaction.ts";
import { estimateNativeTokens, underContextPressure } from "./context-budget.ts";
import { parsePruning } from "./context-pruning.ts";
import { reviewedSinceCheckpoint } from "./context-projection.ts";
import { sessionView } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { agentSource, attached, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import type { NewNode, SessionNode } from "@asterism-app/runtime/shared/session.ts";

const completion = { usage: { input: 190_000, output: 10, total: 190_010, cacheRead: 150_000, cacheWrite: 0, reasoning: 0 },
  finishReason: "stop", rawFinishReason: null, providerResponseId: null,
  extensions: [{ contract: { id: "asterism.builtin/agent.request-context" }, data: { checkpointId: null } }] };
const checkpoint = (compactedThrough: string, summary = "Earlier goal", agent = "a"): NewNode =>
  event(ContextCheckpoint.id, { content: { kind: "summary", text: summary }, compactedThrough, model: "p/m", tokensBefore: 190_010, completion }, { source: agentSource(agent) });
const view = (path: SessionNode[]) => sessionView(nodeView("s", "", path, path.at(-1)?.id ?? null));
const context = (path: SessionNode[]) => projectAgentContext(view(path), "a");
function pathOf(...values: NewNode[]): SessionNode[] {
  return values.map((value, index) => node(String(index), index ? String(index - 1) : null, value));
}
function append(path: SessionNode[], value: NewNode) {
  path.push(node(String(path.length), path.at(-1)?.id ?? null, value));
}

it("uses the newest applicable checkpoint, including a newer portable summary in native mode", () => {
  const path = pathOf(message("a", "old"), message("a", "middle"), message("a", "latest"));
  const native = (protocol: string, compactedThrough: string) => event(ContextCheckpoint.id, {
    compactedThrough, model: "source/model", completion, tokensBefore: 190_000, content: { kind: "native", protocol, payload: { opaque: true } },
  }, { source: agentSource("a") });
  append(path, native("openai-responses", "0"));
  append(path, event(ContextPruning.id, { reasons: {}, model: "p/m", completion, tokensBefore: 180_000 }, { source: agentSource("a") }));
  const responses = () => projectAgentContext(view(path), "a", { compaction: "native", protocol: "openai-responses" });
  const messages = () => projectAgentContext(view(path), "a", { compaction: "native", protocol: "anthropic" });
  expect(reviewedSinceCheckpoint(responses())).toBe(true);
  expect(contextMessages(messages())).toHaveLength(3);

  append(path, checkpoint("1", "Decision from the middle turn"));
  append(path, native("anthropic", "1"));
  const selected = responses();
  expect(contextMessages(selected)).toMatchObject([
    { kind: "context", parts: [{ text: expect.stringContaining("Decision from the middle turn") }] },
    { kind: "input", parts: [{ text: "latest" }] },
  ]);
  expect(reviewedSinceCheckpoint(selected)).toBe(false);
  expect(messages().checkpoint?.record.id).toBe("6");
  const summary = projectAgentContext(view(path), "a", { compaction: "summary", protocol: "anthropic" });
  expect(summary.checkpoint?.record.id).toBe("5");
});

describe("Context pruning", () => {
  it("rejects the entire selection when a target is outside the review or lacks a reason", () => {
    const targets = new Map([["T1", "1"]]);
    expect(() => parsePruning('{"T1":"duplicate","T2":"wrong path"}', targets)).toThrow();
    expect(() => parsePruning('{"1":"raw record ID"}', targets)).toThrow();
    expect(() => parsePruning('{"T1":"  "}', targets)).toThrow();
    expect(() => parsePruning("[]", targets)).toThrow();
    expect(parsePruning("{}", targets)).toEqual({});
  });

  it("adjusts measured input only for removals in that input, counting newer exchanges in their projected form", () => {
    const large = { kind: "succeeded" as const, data: null, model: [{ kind: "text" as const, text: "data".repeat(30_000) }] };
    const path = pathOf(message("a", "Inspect"),
      call("a", "first", 0, "same-id", { requestParentId: "0", outcome: large }),
      call("a", "second", 0, "same-id", { requestParentId: "1", outcome: large, completion }),
      event(ContextPruning.id, { model: "p/m", tokensBefore: 220_000, completion,
        reasons: { "1": "Redundant", "2": "Superseded" } }, { source: agentSource("a") }));
    const projection = context(path);
    const entry = projection.path[2]!;
    if (entry.kind !== "execution") throw new Error("Expected an execution");
    entry.block.source = { ...entry.block.source, scope: JSON.stringify(["p", "anthropic", "https://example.test", "m"]) };
    const estimate = estimateContext(projection, "p/m", 100);
    // Only the first 30k result was part of the 190k input. Both removal notes remain.
    expect(estimate).toBeGreaterThan(160_000);
    expect(estimate).toBeLessThan(161_000);
  });

  it("retains reported pressure when an empty selection leaves the context unchanged", () => {
    const path = pathOf(message("a", "Inspect"),
      call("a", "r", 0, "kept", { requestParentId: "0", completion }),
      event(ContextPruning.id, { model: "p/m", tokensBefore: 190_010, completion, reasons: {} }, { source: agentSource("a") }));
    const projection = context(path);
    const entry = projection.path[1]!;
    if (entry.kind !== "execution") throw new Error("Expected an execution");
    entry.block.source = { ...entry.block.source, scope: JSON.stringify(["p", "anthropic", "https://example.test", "m"]) };
    expect(estimateContext(projection, "p/m", 0)).toBeGreaterThanOrEqual(190_000);
  });

  it("replaces one parallel call only on the reviewing Agent's path and keeps it removed across a retained boundary", () => {
    const path = pathOf(message("a", "Old"), message("a", "Inspect"),
      call("a", "r", 0, "discard", { requestParentId: "1", completion, arguments: "old argument" }),
      call("a", "r", 1, "keep", { requestParentId: "1" }));
    const pruning = (agent: string) => event(ContextPruning.id, { model: "p/m", tokensBefore: 190_010, completion,
      reasons: { "2": "wrong <file> & path" } }, { source: agentSource(agent) });
    const original = projectForAgent(view(path), "a");
    append(path, pruning("b"));
    expect(projectForAgent(view(path), "a")).toEqual(original);
    append(path, pruning("a"));
    const current = projectForAgent(view(path), "a");
    expect(current.slice(2)).toMatchObject([
      { kind: "output", parts: [{ kind: "text", text: expect.stringContaining("wrong &lt;file&gt; &amp; path") }, { kind: "toolcall", callId: "keep" }] },
      { kind: "result", callId: "keep" },
    ]);
    expect(JSON.stringify(current)).not.toContain("old argument");
    expect(estimateContext(context(path), "p/m", 0)).toBeLessThan(1000);
    expect(projectForAgent(view(path.slice(0, -1)), "a")).toEqual(original);
    append(path, checkpoint("0"));
    expect(projectForAgent(view(path), "a").slice(1)).toEqual(current.slice(1));
  });
});

// Compaction replaces only the prefix; original text, tool pairing, branches, and request starting points remain unchanged.
describe("Context compaction boundaries", () => {
  it("shortens segment overlap only as far as the first input after intervening events", () => {
    const path = pathOf(message("a", "Earlier"), attached("a", "files", "x".repeat(4_000)),
      message("a", "Keep this"), message("a", "y".repeat(120_000)));
    // The preferred cut would retain an event first. Both the event and the next input fit in 2k.
    expect(planCompaction(context(path), 2_000)).toEqual({ compactedThrough: "1", replace: 2, read: 3 });
    // A smaller segment cannot cross the event to reach that input.
    expect(planCompaction(context(path), 500)).toBeNull();
  });

  // Tool results commit in completion order; continuing from the first result does not imply that earlier ordinals were compacted.
  it("allows a branch ending at a higher-ordinal tool result when the retention boundary precedes its request", () => {
    const path = pathOf(message("a", "Old request"), message("a", "Kept request"), checkpoint("0"),
      message("a", "New request"), call("a", "parallel", 1, "second", { requestParentId: "3" }),
      call("a", "parallel", 0, "first", { requestParentId: "3" }));
    expect(projectForAgent(view(path.slice(0, -1)), "a").filter(item => item.kind === "result")).toHaveLength(1);
    expect(projectForAgent(view(path), "a").filter(item => item.kind === "result")).toHaveLength(2);
    append(path, checkpoint("4"));
    expect(() => context(path)).toThrow("splits a response");
  });
  // Metadata may span the entire tree; model projection must not materialize the superseded prefix.
  it("reads only the latest summary and retained bodies and never falls back from an unreadable latest summary", () => {
    const path = pathOf(message("a", "Old input"), text("a", "old", 0, "Old output", { requestParentId: "0" }),
      message("a", "Retained input"), text("a", "new", 0, "Retained output", { requestParentId: "2" }), checkpoint("1"));
    const source = nodeView("s", "", path, "4");
    const original = source.readMissing;
    const observed: string[] = [];
    vi.spyOn(source, "readMissing").mockImplementation((query, known) => {
      const result = original(query, known);
      observed.push(...result.missing.map(value => value.node.id));
      return result;
    });
    expect(projectForAgent(sessionView(source), "a").slice(1).map(item => item.kind)).toEqual(["input", "output"]);
    expect(new Set(observed)).toEqual(new Set(["2", "3", "4"]));
    append(path, event(ContextCheckpoint.id, { malformed: true }, { source: agentSource("a") }));
    expect(() => context(path)).toThrow("could not be decoded");
  });
  it("Preserves recent original text, native data, and complete tool batches without losing interleaved events", () => {
    const path = pathOf(message("a", "Old goal"), text("a", "old", 0, "Old answer", { requestParentId: "0" }),
      message("a", "Recent request" + "r".repeat(80_000)),
      attached("a", "during"),
      thinking("a", "r", 0, "Private thought", { requestParentId: "2", continuation: { anthropic: { signature: "signature" } } }),
      call("a", "r", 1, "c1", { requestParentId: "2" }),
      attached("a", "between"), call("a", "r", 2, "c2", { requestParentId: "2" }));
    const original = structuredClone(path), full = projectForAgent(view(path), "a");
    const plan = planCompaction(context(path))!;
    expect(plan.compactedThrough).toBe("1");
    append(path, checkpoint(plan.compactedThrough));
    const projected = projectForAgent(view(path), "a");
    expect(projected.slice(1)).toEqual(full.slice(2));
    expect(projected.slice(1).map(item => item.kind)).toEqual(["input", "output", "result", "result", "context", "context"]);
    expect(path.slice(0, original.length)).toEqual(original);
    // Continuing from any node before a summary does not consume that later summary prematurely; another agent's summary does not replace this agent's context.
    expect(projectForAgent(view(path.slice(0, -1)), "a")).toEqual(full);
    append(path, checkpoint("1", "Other agent summary", "b"));
    expect(projectForAgent(view(path), "a")).toEqual(projected);
  });

  it("An oversized turn can retain content starting at a complete response, and a request starting point within the summarized prefix remains valid", () => {
    const path = pathOf(message("a", "Long-running request"),
      call("a", "r1", 0, "old-tool", { requestParentId: "0" }),
      attached("a", "during-r2"),
      call("a", "r2", 0, "new-tool", { requestParentId: "1", outcome: { kind: "succeeded", data: null,
        model: [{ kind: "text", text: "R".repeat(90_000) }] } }));
    const before = projectForAgent(view(path), "a");
    const plan = planCompaction(context(path))!;
    expect(plan.compactedThrough).toBe("1"); // Intervening events occur earlier on the physical path and must also be retained.
    append(path, checkpoint(plan.compactedThrough));
    expect(projectForAgent(view(path), "a").slice(1)).toEqual(before.slice(3));
  });

  it("Repeated compaction carries forward the previous summary and surviving original text without resummarizing the replaced prefix or stacking summaries", () => {
    const path = pathOf(message("a", "Ancient detail"), text("a", "r0", 0, "Ancient answer", { requestParentId: "0" }),
      message("a", "Previously retained" + "r".repeat(80_000)), text("a", "r1", 0, "Recent answer", { requestParentId: "2" }));
    append(path, checkpoint("1", "Persistent decision"));
    append(path, message("a", "Newest request" + "n".repeat(80_000)));
    append(path, text("a", "r2", 0, "Newest answer", { requestParentId: "5" }));
    const before = contextMessages(context(path));
    const plan = planCompaction(context(path))!;
    expect(plan.compactedThrough).toBe("4");
    expect(before[0]).toMatchObject({ kind: "context", parts: [{ text: expect.stringContaining("Persistent decision") }] });
    append(path, checkpoint(plan.compactedThrough, "Merged decision"));
    const after = projectForAgent(view(path), "a");
    expect(after[0]).toMatchObject({ kind: "context", parts: [{ text: expect.stringContaining("Merged decision") }] });
    expect(after.slice(1)).toEqual(before.slice(3));
  });

  it("Explicitly rejects corrupt boundaries instead of silently losing content when a boundary falls within a tool response", () => {
    const path = pathOf(message("a", "go"), call("a", "r", 0, "c1", { requestParentId: "0" }),
      call("a", "r", 1, "c2", { requestParentId: "0" }), checkpoint("1"));
    expect(() => context(path)).toThrow("splits a response");
    path[path.length - 1] = node("3", "2", checkpoint("missing"));
    expect(() => context(path)).toThrow("not a preceding record");
  });

  it("Reported input includes cached tokens and is counted once; new tool results enter the budget, and old anchors are not reused after compaction or a model switch", () => {
    const path = pathOf(message("a", "Input"),
      call("a", "r", 0, "c", { requestParentId: "0", completion, outcome: { kind: "succeeded", data: null,
        model: [{ kind: "text", text: "result".repeat(4000) }] } }));
    const record = path[1]!;
    const data = Execution.schema.parse(record.data);
    if (data.type !== "block") throw new Error("Expected a block");
    record.data = { ...data, block: { ...data.block, source: { ...data.block.source, model: "p/m:high", scope: JSON.stringify(["p", "anthropic", "https://example.test", "m"]) } } };
    const estimated = estimateContext(context(path), "p/m", 100);
    expect(estimated).toBeGreaterThan(196_000);
    expect(estimated).toBeLessThan(197_000); // Do not add the 150k cacheRead a second time.
    expect(estimateContext(context(path), "other/model", 100)).toBeLessThan(7000);
    expect(estimateContext(context(path), "p/m:high", 100)).toBeLessThan(7000);
    append(path, checkpoint("0"));
    expect(estimateContext(context(path), "p/m", 100)).toBeLessThan(7000);
  });

});

// The reserve scales with large windows but retains headroom on smaller windows; unknown capacity cannot supply a trigger.
describe("Automatic compaction threshold", () => {
  it("does not spend the retention budget on opaque continuation data", () => {
    const path = pathOf(message("a", "Old request"), message("a", "Keep this"),
      thinking("a", "r", 0, "", { requestParentId: "1", summary: "Review", continuation: { signature: "z".repeat(100_000) } }),
      text("a", "r", 1, "Done", { requestParentId: "1" }));
    const projection = context(path);
    expect(planCompaction(projection)).toBeNull();
    expect(estimateContext(projection, "p/m", 0)).toBeLessThan(100);
  });

  it("uses measured native output when available and estimates only readable text otherwise", () => {
    const checkpoint = { kind: "native", protocol: "anthropic", text: "Five!", payload: { signature: "x".repeat(1000) } } as const;
    expect(estimateNativeTokens(checkpoint, null)).toBe(2);
    expect(estimateNativeTokens(checkpoint, 0)).toBe(0);
    const opaque = { kind: "native", protocol: "openai-responses", payload: "ciphertext" } as const;
    expect(estimateNativeTokens(opaque, undefined)).toBe(0);
    expect(estimateNativeTokens({ ...opaque, retainedCharacters: 40_000 }, null)).toBe(10_000);
    expect(estimateNativeTokens({ ...opaque, retainedCharacters: 40_000 }, 75)).toBe(75);
  });

  it.each([
    { window: 1_000_000, threshold: 850_000 },
    { window: 32_768, threshold: 24_576 },
    { window: 100_000, threshold: 83_616 },
    { window: 200_001, threshold: 170_000 },
  ])("triggers only above $threshold for a $window-token window", ({ window, threshold }) => {
    expect(underContextPressure(threshold, window)).toBe(false);
    expect(underContextPressure(threshold + 1, window)).toBe(true);
  });
  it.each([null, undefined])("does not invent capacity when the window is %s", window => {
    expect(underContextPressure(2_000_000, window)).toBe(false);
  });
});

it("isolates interleaved runs from ungrouped records and from other runs' native checkpoints", () => {
  const path = pathOf(
    { ...message("a", "First"), group: "one" },
    { ...message("a", "Second"), group: "two" },
    { ...event(ContextCheckpoint.id, { content: { kind: "native", protocol: "openai-responses", payload: { opaque: true } },
      compactedThrough: "0", model: "p/m", completion, tokensBefore: 190_000 }, { source: agentSource("a") }), group: "one" },
    message("a", "Ungrouped"),
    { ...text("a", "reply", 0, "Working", { requestParentId: "1" }), group: "two" },
    checkpoint("3", "Default timeline only"),
  );
  const first = projectAgentContext(view(path), "a", undefined, "one");
  expect(first.checkpoint?.data.content.kind).toBe("native");
  const second = projectAgentContext(view(path), "a", undefined, "two");
  expect(second.checkpoint).toBeNull();
  expect(contextMessages(second)).toMatchObject([
    { kind: "input", parts: [{ text: "Second" }] },
    { kind: "output", parts: [{ text: "Working" }] },
  ]);
});

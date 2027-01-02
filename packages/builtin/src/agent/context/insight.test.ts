import { describe, expect, it } from "vitest";
import { present, type ModelCompletion } from "@asterism-app/sdk/contracts";
import { sessionView } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { agentSource, attached, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import type { NewNode, SessionNode } from "@asterism-app/runtime/shared/session.ts";
import { ContextPruning, ContextCheckpoint, AgentRequestContext } from "@asterism-app/builtin-api/contracts";
import { allocateTiles, contextInsight, systemComposition } from "./insight.ts";

const completion = (input: number, file?: string): ModelCompletion => ({ finishReason: "stop", rawFinishReason: null, providerResponseId: null,
  usage: { input, output: 1, total: input + 1, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
  ...(file ? { extensions: [present(AgentRequestContext, {
    checkpointId: null, system: [{ kind: "context", file, characters: 5 }], tools: ["resource_list"],
  })] } : {}) });
function pathOf(...values: NewNode[]): SessionNode[] {
  return values.map((value, index) => node(String(index), index ? String(index - 1) : null, value));
}
const insight = (path: SessionNode[], agent = "a") => contextInsight(sessionView(nodeView("s", "", path, path.at(-1)?.id ?? null)), agent);

// Composition counts characters in the next request's model projection; the window and system sections use only saved actual measurements.
describe("Agent context insights", () => {
  it("sums measured categories without inventing a zero-sized row for an absent declaration measurement", () => {
    const system = systemComposition([
      { kind: "system", from: "asterism.builtin", characters: 10 },
      { kind: "skills", from: "asterism.builtin/skills", characters: 20, count: 0 },
      { kind: "context", file: "/project/AGENTS.md", characters: 5 },
      { kind: "context", file: "/other/AGENTS.md", characters: 7 },
    ]);
    expect(system).toEqual({ total: 42, sizes: { system: 10, skills: 20, context: 12 } });
    expect(systemComposition([{ kind: "tools", characters: 0 }]).sizes.tools).toBe(0);
  });

  it("Counts projected conversation code points by category, excluding incomplete blocks, other agents, and prefixes replaced by summaries", () => {
    const path = pathOf(
      message("a", "旧问题"), text("a", "old", 0, "old answer", { requestParentId: "0", completion: completion(900, "/old/AGENTS.md") }),
      message("a", "问题😀"), attached("a", "dir", "linked"),
      thinking("a", "r", 0, "think", { requestParentId: "3" }),
      call("a", "r", 1, "c1", { requestParentId: "3", arguments: { p: 1 } }),
      text("a", "r", 2, "partial", { requestParentId: "3", complete: false }),
      message("b", "other agent"),
    );
    path.push(node("s", "7", event(ContextCheckpoint.id, { content: { kind: "summary", text: "摘要" }, compactedThrough: "1", model: "p/m", tokensBefore: 1000, completion: completion(10) },
      { source: agentSource("a") })));
    const result = insight(path);
    expect(result.conversation.characters).toEqual({
      user: 3, agentMessage: 0, eventMessage: 0, assistant: 0, thinking: 5, toolcall: '{"p":1}'.length, result: 2, context: "linked".length,
      checkpoint: expect.any(Number),
    });
    expect(result.conversation.characters.checkpoint).toBeGreaterThan(2);
    // The summary follows the latest measurement, so the old input no longer represents window usage.
    expect(result.usage).toMatchObject({ input: 900, staleAfterMaintenance: true });
    expect(result.system).toMatchObject({ responseId: "old", diagnostics: { tools: ["resource_list"] } });
  });

  it("counts retained native history instead of the replaced prefix or the opaque payload", () => {
    const path = pathOf(message("a", "Original conversation"), event(ContextCheckpoint.id, {
      content: { kind: "native", protocol: "openai-responses", payload: { opaque: true }, retainedCharacters: 7 },
      compactedThrough: "0", model: "p/m", tokensBefore: 1000, completion: completion(30),
    }, { source: agentSource("a") }));
    expect(insight(path).conversation).toMatchObject({ total: 7, characters: { user: 0, checkpoint: 7 } });
  });

  it("Invalidates reported window usage only after nonempty pruning reviews, leaving empty reviews valid", () => {
    const base = pathOf(
      message("a", "Inspect"),
      call("a", "r", 0, "c1", { requestParentId: "0", completion: completion(500, "/AGENTS.md") }),
    );
    const withEmptyPruning = [...base, node("2", "1", event(ContextPruning.id, { reasons: {}, model: "p/m", tokensBefore: 500, completion: completion(500) },
      { source: agentSource("a") }))];
    expect(insight(withEmptyPruning).usage).toMatchObject({ input: 500, staleAfterMaintenance: false });
    const withEffectivePruning = [...base, node("2", "1", event(ContextPruning.id, { reasons: { "1": "duplicate" }, model: "p/m", tokensBefore: 500, completion: completion(500) },
      { source: agentSource("a") }))];
    expect(insight(withEffectivePruning).usage).toMatchObject({ input: 500, staleAfterMaintenance: true });
  });

  it("Rewinding to a terminal block retrieves both usage and extensions; a missing extension is not borrowed from an earlier request", () => {
    const nodes = [
      node("0", null, message("a", "go")),
      node("1", "0", text("a", "first", 0, "one", { requestParentId: "0", completion: completion(100, "/a/AGENTS.md") })),
      node("2", "1", message("a", "again")),
      node("3", "2", text("a", "second", 0, "two", { requestParentId: "2", completion: completion(250, "/b/AGENTS.md") })),
      node("4", "2", text("a", "branch", 0, "other", { requestParentId: "2", completion: completion(300) })),
    ];
    const latest = contextInsight(sessionView(nodeView("s", "", nodes, "3")), "a");
    expect(latest.usage).toMatchObject({ input: 250, staleAfterMaintenance: false });
    expect(latest.system?.diagnostics.system).toEqual([{ kind: "context", file: "/b/AGENTS.md", characters: 5 }]);
    const earlier = contextInsight(sessionView(nodeView("s", "", nodes, "1")), "a");
    expect(earlier.usage?.input).toBe(100);
    expect(earlier.system?.responseId).toBe("first");
    const branch = contextInsight(sessionView(nodeView("s", "", nodes, "4")), "a");
    expect(branch.usage?.input).toBe(300);
    expect(branch.system).toBeNull();
    expect(insight(pathOf(message("a", "new")))).toMatchObject({ usage: null, system: null });
  });

  it("Allocates a fixed total of tiles by largest remainder, with at least one tile per nonzero category", () => {
    expect(allocateTiles([1, 1000, 0], 100)).toEqual([1, 99, 0]);
    expect(allocateTiles([1, 1, 1], 100).reduce((sum, value) => sum + value, 0)).toBe(100);
    expect(allocateTiles([0, 0], 100)).toEqual([0, 0]);
  });
});

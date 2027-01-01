import { describe, expect, it } from "vitest";
import { ContextPruning, ContextCheckpoint } from "@asterism-app/builtin-api/contracts";
import type { RendererSessionSnapshot } from "@asterism-app/sdk/renderer";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { agentSource, event, message, node, text } from "@asterism-app/runtime/session/test-nodes.ts";
import { readAgentMeasurements } from "./renderer-history.ts";

function fixture(onRead?: () => void, mode: "summary" | "pruning" | "empty-pruning" = "summary") {
  const completion = (input: number) => ({ finishReason: "stop", rawFinishReason: null, providerResponseId: null,
    extensions: [{ contract: { id: "asterism.builtin/agent.request-context" }, data: { checkpointId: null } }],
    usage: { input, output: 1, total: input + 1, cacheRead: 0, cacheWrite: 0, reasoning: 0 } });
  const maintenance = mode === "summary"
    ? node("summary", "latest", event(ContextCheckpoint.id, { content: { kind: "summary", text: "Earlier work" }, compactedThrough: "old-output", model: "p/m",
        tokensBefore: 1000, completion: completion(10) }, { source: agentSource("a") }))
    : node("pruning", "latest", event(ContextPruning.id, { reasons: mode === "pruning" ? { "old-output": "superseded" } : {},
        model: "p/m", tokensBefore: 1000, completion: completion(10) }, { source: agentSource("a") }));
  const nodes = [
    node("old-input", null, message("a", "Old request")),
    node("old-output", "old-input", text("a", "old", 0, "Old response", { completion: completion(100) })),
    node("kept", "old-output", message("a", "Current request")),
    node("latest", "kept", text("a", "new", 0, "Current response", { completion: completion(200) })),
    maintenance,
    node("other", maintenance.id, text("b", "other", 0, "Other response", { completion: completion(999) })),
  ];
  const fixed = sessionSnapshot(nodeView("s", "", nodes, "other")), read: string[] = [];
  const remote: RendererSessionSnapshot = {
    ...fixed,
    records: {
      index: fixed.records.index,
      lastInfo: fixed.records.lastInfo,
      async all(query) {
        const records = fixed.records.all(query);
        read.push(...records.map(record => record.id));
        onRead?.();
        return records;
      },
      async query(contract, query) { return fixed.records.query(contract, query); },
      async first(contract, query) { return fixed.records.first(contract, query); },
      async last(contract, query) { return fixed.records.last(contract, query); },
    },
    resources: {
      async all() { return fixed.resources.all(); },
      async linkedTo(ref) { return fixed.resources.linkedTo(ref); },
      async get(contract, id) { return fixed.resources.get(contract, id); },
    },
  };
  return { remote, read };
}

describe("Agent measurement reads", () => {
  // A permanently mounted usage indicator must not turn a paged conversation into a full-history reader.
  it("reads only the latest own measurement and any subsequent pruning without materializing old or unrelated conversation bodies", async () => {
    const summaryCase = fixture();
    expect((await readAgentMeasurements(summaryCase.remote, "a")).usage).toMatchObject({ input: 200, staleAfterMaintenance: true });
    expect(summaryCase.read).toEqual(["latest", "summary"]);
    const pruningCase = fixture(undefined, "pruning");
    expect((await readAgentMeasurements(pruningCase.remote, "a")).usage).toMatchObject({ input: 200, staleAfterMaintenance: true });
    expect(pruningCase.read.sort()).toEqual(["latest", "pruning"]);
    const emptyPruningCase = fixture(undefined, "empty-pruning");
    expect((await readAgentMeasurements(emptyPruningCase.remote, "a")).usage).toMatchObject({ input: 200, staleAfterMaintenance: false });
    expect(emptyPruningCase.read.sort()).toEqual(["latest", "pruning"]);
  });

  // Cancellation after one remote read ends the whole observation before the next dependent query is issued.
  it("stops a cancelled observation between dependent history reads", async () => {
    const controller = new AbortController();
    const { remote, read } = fixture(() => controller.abort(new Error("View closed")), "pruning");
    await expect(readAgentMeasurements(remote, "a", controller.signal)).rejects.toThrow("View closed");
    expect(read).toEqual(["latest"]);
  });
});

import { describe, expect, it } from "vitest";

import { node, created as make, text, call, event, attached, removed } from "@asterism-app/runtime/session/test-nodes";
import { ViewRegistry } from "../../modules/registry";
import builtinRenderer from "../../../../packages/builtin/src/renderer";
import { AgentInputMessage, ToolExecution } from "@asterism-app/builtin-api/contracts";
import { DirectoryList } from "../../../../packages/builtin/src/filesystem/contract";
import { workbenchRecordViews } from "../workbench/records";
import { historyDirectory, historyEntry, historyResourceViews, matchesHistoryView } from "./history-navigation";

import { toRecord } from "@asterism-app/runtime/plugins/records";
import { nodeInfo } from "@asterism-app/runtime/session/view";
import type { SessionNode } from "@asterism-app/runtime/shared/session";

function historyEntries(nodes: readonly SessionNode[], views: ViewRegistry) {
  const infos = nodes.map((node, index) => nodeInfo(node, index + 1));
  const records = nodes.map((node, index) => toRecord(node, index + 1));
  const directory = historyDirectory(infos, records);
  return infos.map((info, index) => historyEntry(info, records[index]!, directory, views));
}
const created = (id: string, title: string, kind = "agent") => make(id, title, kind);
const views = new ViewRegistry([...builtinRenderer.modules ?? [], workbenchRecordViews]);

describe("History navigation contract", () => {
  // Renaming affects only descendants of that event; displaying the whole tree in append order must not carry names from one branch into another.
  it("historical titles inherit renames along parent nodes, while old records and sibling branches retain their own names", () => {
    const nodes = [
      node("1", null, created("a", "Alpha")),
      node("2", "1", created("n", "Original", "note")),
      node("3", "2", attached("a", "n", null)),
      node("4", "3", event("resource_renamed", { id: "n", title: "Revised" })),
      node("5", "4", attached("a", "n", null)),
      node("6", "3", event("resource_renamed", { id: "n", title: "Alternative" })),
      node("7", "6", attached("a", "n", null)),
      node("8", "5", attached("a", "n", null)),
    ];
    const entries = historyEntries(nodes, views);
    expect([entries[2].title, entries[4].title, entries[6].title, entries[7].title]).toEqual([
      "Linked resource", "Linked resource", "Linked resource", "Linked resource",
    ]);
    expect([entries[2].detail, entries[4].detail, entries[6].detail, entries[7].detail]).toEqual([
      "Original → Alpha", "Revised → Alpha", "Alternative → Alpha", "Revised → Alpha",
    ]);
    expect({ title: entries[3].title, detail: entries[3].detail }).toEqual({ title: "Renamed resource", detail: "Revised" });
  });
  it("resource views filter by source identity without including agents with the same name, link events, or tool targets", () => {
    const nodes = [
      node("1", null, created("a", "Same name")),
      node("2", "1", created("b", "Same name")),
      node("3", "2", created("n", "Read target", "note")),
      node("4", "3", text("a", "r", 0, "A output")),
      node("5", "4", attached("a", "n", null)),
      node("6", "5", call("a", "r", 1, "call", { name: "resource_call", arguments: { resource_id: "n", tool: "read", args: {} } })),
      node("7", "6", text("b", "r", 0, "B output")),
      node("8", "7", event("example/session-event", {})),
    ];
    const entries = historyEntries(nodes, views);
    expect(entries.filter(entry => matchesHistoryView(entry, { kind: "resource", resourceId: "a" })).map(entry => entry.node.id)).toEqual(["4", "6"]);
    expect(entries.filter(entry => matchesHistoryView(entry, { kind: "session" })).map(entry => entry.node.id)).toEqual(["1", "2", "3", "5", "8"]);
    expect(entries.filter(entry => matchesHistoryView(entry, { kind: "resources" })).map(entry => entry.node.id)).toEqual(["4", "6", "7"]);
    expect(entries.filter(entry => matchesHistoryView(entry, { kind: "all" }))).toHaveLength(8);
    expect(historyResourceViews(entries).map(source => [source.resource.id, source.count])).toEqual([["a", 2], ["b", 1]]);
    expect({ title: entries[7].title, detail: entries[7].detail }).toEqual({ title: "Unknown record", detail: "example/session-event" });
  });
  it("resolves localized tool labels for registered and fixed tools and unwraps freeform fallback names", () => {
    const source = { plugin: "asterism.builtin", resource: { sessionId: "s", id: "a", kind: "asterism.builtin/agent" } };
    const modelSource = { model: "p/m", adapter: "test/1", scope: "s" };
    const nodes = [
      node("1", null, created("a", "Alpha")),
      node("2", "1", event(ToolExecution.id, {
        input: {
          responseId: "r", requestParentId: null, ordinal: 0, complete: false, phantom: false, continuation: null, source: modelSource,
          kind: "toolcall", callId: "c1", name: "resource_call",
          input: { kind: "structured", value: { resource_id: "d", tool: "list", args: {} } },
          draft: null, outcome: null,
        },
        output: {
          kind: "succeeded", implementation: { id: DirectoryList.id },
          model: [{ kind: "text", text: "ok" }], data: null,
        },
      }, { source })),
      node("3", "2", call("a", "r", 1, "c2", { name: "resource_list", arguments: {} })),
      node("4", "3", event(ToolExecution.id, {
        input: {
          responseId: "r", requestParentId: null, ordinal: 2, complete: false, phantom: false, continuation: null, source: modelSource,
          kind: "toolcall", callId: "c3", name: "resource_call_text",
          input: { kind: "freeform", text: "doc patch\n*** Begin Patch" },
          draft: null, outcome: null,
        },
        output: null,
      }, { source })),
    ];
    const entries = historyEntries(nodes, views);
    expect(entries[1]).toMatchObject({ title: "Tool call", detail: "List directory" });
    expect(entries[1].status).toBeUndefined();
    expect(entries[2]).toMatchObject({ title: "Tool call", detail: "List resources" });
    expect(entries[3]).toMatchObject({ title: "Tool call", detail: "patch", status: "incomplete" });
  });
  it("preserves untruncated multiline text for copying while folding and truncating display detail", () => {
    const source = { plugin: "asterism.builtin", resource: { sessionId: "s", id: "a", kind: "agent" } };
    const body = `First line\n${"x".repeat(600)}`;
    const nodes = [
      node("1", null, created("a", "Alpha")),
      node("2", "1", event(AgentInputMessage.id, {
        parts: [{ kind: "text", text: body }],
        startsTurn: true,
        sender: { kind: "user" },
      }, { source })),
    ];
    const entries = historyEntries(nodes, views);
    expect(entries[1].title).toBe("User message");
    expect(entries[1].detail?.length).toBeLessThanOrEqual(500);
    expect(entries[1].detail).not.toContain("\n");
    expect(entries[1].copyText).toBe(body);
  });
  it("self-originated events from removed objects, other branches, and non-agent resources remain available as view sources", () => {
    const nodes = [
      node("1", null, created("r", "Game", "board")),
      node("2", "1", removed("r")),
      node("3", "1", event("board.move", {}, { source: { plugin: "example.board", resource: { sessionId: "s", id: "r", kind: "board" } } })),
    ];
    const entries = historyEntries(nodes, views);
    expect(entries[2]).toMatchObject({ scope: "resource", resource: { id: "r", title: "Game" } });
    expect(historyResourceViews(entries)).toEqual([{ resource: { id: "r", kind: "board", title: "Game" }, count: 1 }]);
    expect(entries.filter(entry => matchesHistoryView(entry, { kind: "resource", resourceId: "r" })).map(entry => entry.node.id)).toEqual(["3"]);
  });

  it("preserves session scope and source titles when one response is interleaved with workbench events and another agent's output", () => {
    const nodes = [
      node("1", null, created("a", "Alpha")),
      node("2", "1", text("a", "r", 0, "First\nparagraph")),
      node("3", "2", created("b", "Beta")),
      node("4", "3", text("b", "other", 0, "Interleaved")),
      node("5", "4", text("a", "r", 1, "Second paragraph")),
    ];
    const entries = historyEntries(nodes, views);
    expect(entries[2].scope).toBe("session");
    expect(entries[3].resource?.title).toBe("Beta");
    expect(entries[4].resource?.title).toBe("Alpha");
  });
});

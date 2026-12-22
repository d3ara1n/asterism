import { describe, expect, it } from "vitest";
import { ContextCheckpoint } from "@asterism-app/builtin-api/contracts";
import { sessionView } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { agentSource, attached, call, event, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import type { NewNode } from "@asterism-app/runtime/shared/session.ts";
import { projectPeekRecords, peekOutline } from "./snapshot.ts";
import { retrieve } from "./retrieval.ts";

function snapshot(...values: NewNode[]) {
  const path = values.map((value, index) => node(String(index), index ? String(index - 1) : null, value));
  return sessionView(nodeView("s", "", path, path.at(-1)?.id ?? null));
}
const summary = event(ContextCheckpoint.id, {
  content: { kind: "summary", text: "Compacted history" }, compactedThrough: "0", model: "p/m", tokensBefore: 100,
  completion: { usage: null, finishReason: "stop", rawFinishReason: null, providerResponseId: null },
}, { source: agentSource("a") });

// Agent investigation contract: record projection preserves original text, timeline order, and status, with access confined to the target snapshot.
describe("peek record projection and retrieval", () => {
  it("includes native checkpoint text or identity in the outline without admitting provider data into retrieval", () => {
    const native = (content: { text?: string }) => event(ContextCheckpoint.id, {
      content: { kind: "native", protocol: "anthropic", payload: { encrypted: "private" }, ...content },
      compactedThrough: "0", model: "p/native", tokensBefore: 100,
      completion: { usage: null, finishReason: "stop", rawFinishReason: null, providerResponseId: null },
    }, { source: agentSource("a") });
    const records = projectPeekRecords(snapshot(message("a", "Start"), native({ text: "Earlier work" }), native({})), "a", true);
    const outline = peekOutline(records);
    expect(outline).toContain("Earlier work");
    expect(outline).toContain("anthropic");
    expect(outline).toContain("p/native");
    expect(JSON.stringify(records)).not.toContain("private");
  });

  it("Original text before compaction and incomplete records remain readable; other agents and private events do not enter the projection", () => {
    const records = projectPeekRecords(snapshot(
      message("a", "Original decision"), message("b", "Other agent"),
      call("a", "r", 1, "c", { arguments: { path: "/saved/path" }, outcome: { kind: "failed", data: { diff: "Evidence" },
        error: { code: "failed", message: "Failed" }, model: [{ kind: "text", text: "Saved result" }] } }),
      attached("a", "during"), text("a", "r", 0, "Partial answer", { complete: false }),
      summary, attached("b", "other"), event("private", { secret: "Private event" }),
    ), "a", false);
    expect(records.map(record => [record.id, record.kind])).toEqual([
      ["0", "user"], ["2", "tool"], ["3", "context"], ["4", "assistant"], ["5", "summary"],
    ]);
    expect(records[0]!.text).toBe("Original decision");
    expect(records[1]).toMatchObject({ status: "failed", text: expect.stringContaining("Saved result"), detail: '{"diff":"Evidence"}' });
    expect(records[1]!.text).not.toContain("Evidence");
    expect(records[3]).toMatchObject({ status: "incomplete", text: "Partial answer" });
    expect(JSON.stringify(records)).not.toMatch(/Other agent|other attached|Private event/);
  });

  it("keeps tool model views separate from raw outcome detail, searches both, and omits identical raw detail", () => {
    const records = projectPeekRecords(snapshot(
      call("a", "r", 0, "edit", { arguments: { path: "app.ts" }, outcome: { kind: "succeeded", data: { diff: "@@ -1 +1 @@\n-old\n+new" },
        model: [{ kind: "text", text: "Content saved (+1 -1)." }] } }),
      call("a", "r", 1, "json", { arguments: {}, outcome: { kind: "succeeded", data: { count: 3 },
        model: [{ kind: "text", text: '{"count":3}' }] } }),
    ), "a", false);
    const outline = peekOutline(records);
    expect(outline).toContain('"detailLength":34');
    expect(records[1]!.detail).toBeUndefined();

    const defaultRead = retrieve(records, { name: "read_records", callId: "r1", input: { kind: "structured", value: { id: "0" } } });
    expect(defaultRead.result.outcome.data).toMatchObject({ detailLength: 34, text: expect.stringContaining("Content saved (+1 -1).") });
    expect((defaultRead.result.outcome.data as { text: string }).text).not.toContain("-old");

    const foundInDetail = retrieve(records, { name: "search_records", callId: "s1", input: { kind: "structured", value: { query: "+new" } } });
    expect(foundInDetail.result.outcome.data).toMatchObject({ matches: [{ id: "0", section: "detail", detailLength: 34, excerpt: expect.stringContaining("+new") }] });

    const detailRead = retrieve(records, { name: "read_records", callId: "r2", input: { kind: "structured", value: { id: "0", section: "detail", limit: 12 } } });
    expect(detailRead.result.outcome.data).toMatchObject({ section: "detail", text: '{"diff":"@@ ', nextOffset: 12 });

    expect(retrieve(records, { name: "read_records", callId: "r3", input: { kind: "structured", value: { id: "1", section: "detail" } } }).result.outcome.kind).toBe("rejected");
  });

  it("Includes long dialogue in full while leaving tool and thinking text for retrieval", () => {
    const dialogue = "Long dialogue ".repeat(2000);
    const records = projectPeekRecords(snapshot(
      message("a", dialogue), text("a", "r", 0, "Assistant conclusion"), summary,
      call("a", "r", 1, "c", { arguments: { path: "hidden-tool-argument" } }),
      thinking("a", "r", 2, "hidden-thinking-body"),
    ), "a", true);
    const outline = peekOutline(records);
    expect(outline).toContain(dialogue);
    expect(outline).toContain("Assistant conclusion");
    expect(outline).toContain("Compacted history");
    expect(outline).toContain('"kind":"tool"');
    expect(outline).toContain('"kind":"thinking"');
    expect(outline).not.toMatch(/hidden-tool-argument|hidden-thinking-body/);
    expect(retrieve(records, { name: "read_records", callId: "read", input: { kind: "structured", value: { id: "4" } } }).result.outcome.data)
      .toMatchObject({ text: "hidden-thinking-body" });
  });

  it("Thinking is consistently excluded by default from outline, search, and reads; explicit inclusion still reads only public text", () => {
    const view = snapshot(thinking("a", "r", 0, "Readable reasoning", {
      summary: "Thinking summary", continuation: { anthropic: { signature: "secret-signature" } },
    }));
    const excluded = projectPeekRecords(view, "a", false);
    expect(excluded).toEqual([]);
    expect(retrieve(excluded, { name: "read_records", callId: "read", input: { kind: "structured", value: { id: "0" } } }).result.outcome.kind).toBe("rejected");
    const admitted = projectPeekRecords(view, "a", true);
    expect(admitted[0]!.text).toContain("Readable reasoning");
    expect(admitted[0]!.text).toContain("Thinking summary");
    expect(JSON.stringify(admitted)).not.toContain("secret-signature");
  });

  it("Paginates searches and record text, and rejects IDs outside the snapshot", () => {
    const records = projectPeekRecords(snapshot(message("a", "First evidence"), message("a", "Second EVIDENCE")), "a", false);
    const first = retrieve(records, { name: "search_records", callId: "s1", input: { kind: "structured", value: { query: "evidence", limit: 1 } } });
    expect(first.ids).toEqual(["0"]);
    expect(first.result.outcome.data).toMatchObject({ nextCursor: 1 });
    expect(retrieve(records, { name: "search_records", callId: "s2", input: { kind: "structured", value: { query: "", cursor: 1 } } }).ids).toEqual(["1"]);
    const part = retrieve(records, { name: "read_records", callId: "r1", input: { kind: "structured", value: { id: "0", limit: 6 } } });
    expect(part.result.outcome.data).toMatchObject({ text: "First ", nextOffset: 6 });
    expect(retrieve(records, { name: "read_records", callId: "r2", input: { kind: "structured", value: { id: "0", offset: 6 } } }).result.outcome.data)
      .toMatchObject({ text: "evidence", nextOffset: null });
    expect(retrieve(records, { name: "read_records", callId: "bad", input: { kind: "structured", value: { id: "other-agent" } } }).result.outcome.kind).toBe("rejected");
  });
});

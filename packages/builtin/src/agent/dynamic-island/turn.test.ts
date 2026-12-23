import { sessionSnapshot } from "@asterism-app/runtime/plugins/records";
import { call, message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes";
import { nodeView } from "@asterism-app/runtime/session/view";
import type { ModelLiveBlock } from "@asterism-app/sdk/contracts";
import { expect, it } from "vitest";
import { readRecords } from "../../shared/record-reading";
import { islandPosition, islandReply, islandTurnRead, type TurnCache } from "./turn";

function turn(path: ReturnType<typeof node>[], cache: TurnCache = { current: null }, reads: string[] = []) {
  const snapshot = sessionSnapshot(nodeView("s", "", path, path.at(-1)?.id ?? null));
  const position = islandPosition(snapshot.records, "a");
  return readRecords(islandTurnRead("a", position, cache), query => {
    const records = snapshot.records.all(query);
    reads.push(...records.map(record => record.id));
    return records;
  });
}

it("keeps the original input and last visible text across a steer, reasoning and a terminal tool, but not a new turn", () => {
  const path = [
    node("first", null, message("a", "Investigate")),
    node("steer", "first", message("a", "Focus on the index", false)),
    node("progress", "steer", text("a", "r", 0, "Index found")),
    node("reason", "progress", thinking("a", "r", 1, "internal")),
    node("tool", "reason", call("a", "r", 2, "read")),
    node("other", "tool", text("b", "different", 0, "Other agent")),
  ];
  expect(turn(path)).toMatchObject({ input: { text: "Investigate" }, reply: { text: "Index found" } });
  expect(turn([...path, node("next", "other", message("a", "Start over"))])).toMatchObject({ reply: null });
});

it("reads back through a non-text tail in bounded pages and stops before the older conversation", () => {
  const path = [node("input", null, message("a", "Investigate"))];
  for (let i = 0; i < 40; i++) path.push(node(`text-${i}`, path.at(-1)!.id, text("a", "r", i, `Update ${i}`)));
  for (let i = 0; i < 20; i++) path.push(node(`reason-${i}`, path.at(-1)!.id, thinking("a", "s", i)));
  const reads: string[] = [];
  expect(turn(path, undefined, reads)?.reply?.text).toBe("Update 39");
  expect(reads).not.toContain("text-0");
});

it("reuses unaffected messages without body reads but drops a prior branch or a previous turn", () => {
  const cache: TurnCache = { current: null };
  const input = node("input", null, message("a", "First"));
  const path = [input, node("saved", "input", text("a", "r", 0, "Old answer"))];
  turn(path, cache);
  const reads: string[] = [];
  expect(turn([...path, node("b", "saved", message("b", "Other"))], cache, reads)?.reply?.text).toBe("Old answer");
  expect(reads).toEqual([]);
  expect(turn([input, node("branch", "input", thinking("a", "branch-r", 0))], cache)?.reply).toBeNull();
  turn(path, cache);
  expect(turn([...path, node("new", "saved", message("a", "Second"))], cache))
    .toMatchObject({ input: { text: "Second" }, reply: null });
});

it("retains reply identity across a delta and persistence; only visible new text advances it", () => {
  const live: ModelLiveBlock = { id: "live", kind: "text", responseId: "r", ordinal: 0, text: "One", endedAt: null };
  const identity = islandReply(null, [live])!.identity;
  const delta = { ...live, text: "One more" };
  expect(islandReply(null, [delta])).toEqual({ identity, text: "One more", streaming: true });
  const saved = turn([node("input", null, message("a", "Count")), node("saved", "input", text("a", "r", 0, "One more."))])!.reply;
  expect(islandReply(saved, [delta])).toEqual({ identity, text: "One more.", streaming: false });
  const next = { ...live, ordinal: 1, text: " " };
  expect(islandReply(saved, [next])).toEqual(saved);
  expect(islandReply(saved, [{ ...next, text: "Two" }])!.identity).not.toBe(identity);
});

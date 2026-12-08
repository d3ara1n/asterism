import { describe, expect, it } from "vitest";
import { applyNoteDelta, buildNoteChange, computeNoteDelta, NOTE_SNAPSHOT_INTERVAL } from "./delta.ts";

describe("note progressive delta", () => {
  it("replays single-region, multi-hunk, CRLF, empty, and no-final-newline changes losslessly", () => {
    const cases: readonly [string, string][] = [
      ["", "hello"],
      ["hello", ""],
      ["hello", "hello\n"],
      ["line1\r\nline2\r\nline3", "line1\r\nLINE2\r\nline3"],
      ["alpha\nbeta\ngamma\ndelta\nepsilon\n", "alpha\nBETA\ngamma\ndelta\nEPSILON\n"],
      ["a".repeat(600) + "\nkeep\n" + "b".repeat(600), "a".repeat(300) + "X" + "a".repeat(299) + "\nkeep\n" + "b".repeat(599) + "Y"],
      ["🚀 prefix\nmiddle\nsuffix 🎉", "🚀 prefix\nupdated middle\nsuffix 🎉"],
    ];
    for (const [before, after] of cases) {
      const ops = computeNoteDelta(before, after);
      expect(ops).not.toBeNull();
      expect(applyNoteDelta(before, ops!)).toBe(after);
    }
  });

  it("picks delta or snapshot strictly by serialized size and checkpoint bound", () => {
    const longBody = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}: baseline content for testing incremental updates.`).join("\n");
    const smallEdit = longBody.replace("Paragraph 20: baseline", "Paragraph 20: revised");
    const deltaChange = buildNoteChange(longBody, smallEdit, 0);
    expect(deltaChange.kind).toBe("delta");
    if (deltaChange.kind === "delta") expect(applyNoteDelta(longBody, deltaChange.ops)).toBe(smallEdit);

    // Full replacement: delta would contain the full new text plus overhead, so snapshot wins automatically.
    const rewritten = "Completely different short text";
    expect(buildNoteChange(longBody, rewritten, 0)).toEqual({ kind: "snapshot", text: rewritten });

    // Checkpoint interval forces a snapshot even for a tiny change.
    expect(buildNoteChange(longBody, smallEdit, NOTE_SNAPSHOT_INTERVAL)).toEqual({ kind: "snapshot", text: smallEdit });
  });

  it("keeps UTF-16 surrogate pairs intact when computing prefix and suffix edges", () => {
    const cases: readonly [string, string][] = [
      ["😀", "😁"],
      ["a\uD83D\uDE00", "a\uD83C\uDE00"],
      ["prefix 😀 suffix", "prefix 😁 suffix"],
      ["line 1\n😀\nline 3", "line 1\n😁\nline 3"],
    ];
    for (const [before, after] of cases) {
      const ops = computeNoteDelta(before, after);
      expect(ops).not.toBeNull();
      for (const [, , ins] of ops!) {
        expect((ins as string & { isWellFormed(): boolean }).isWellFormed()).toBe(true);
      }
      expect(applyNoteDelta(before, ops!)).toBe(after);
    }
  });

  it("falls back to null and snapshot when delta operations exceed the op budget", () => {
    const before = Array.from({ length: 600 }, (_, i) => (i % 2 === 0 ? `line-${i}-old` : `shared-${i}`)).join("\n");
    const after = Array.from({ length: 600 }, (_, i) => (i % 2 === 0 ? `line-${i}-new` : `shared-${i}`)).join("\n");
    expect(computeNoteDelta(before, after)).toBeNull();
    expect(buildNoteChange(before, after, 0)).toEqual({ kind: "snapshot", text: after });
  });

  it("rejects out-of-bounds or negative delta operations", () => {
    expect(applyNoteDelta("abc", [[2, 2, "x"]])).toBeNull();
    expect(applyNoteDelta("abc", [[-1, 0, "x"]])).toBeNull();
    expect(applyNoteDelta("abc", [[0, -1, "x"]])).toBeNull();
  });
});

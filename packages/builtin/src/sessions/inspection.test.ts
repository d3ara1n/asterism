import { describe, expect, it } from "vitest";
import type { Json } from "@asterism-app/sdk/contracts";
import {
  formatJsonPath, getAtJsonPath, parseJsonPath, sliceRecordField, truncateRecordData, truncateRecords,
} from "./inspection.ts";

describe("JSON path formatting and resolution", () => {
  it("round-trips nested identifiers, array indices, and special keys", () => {
    const data: Json = {
      block: { text: "hello" },
      parts: [{ "a.b": [{ "quote\"key": "target" }] }],
    };
    const path = formatJsonPath(["parts", 0, "a.b", 0, "quote\"key"]);
    expect(path).toBe('parts[0]["a.b"][0]["quote\\"key"]');
    expect(parseJsonPath(path)).toEqual(["parts", 0, "a.b", 0, "quote\"key"]);
    expect(getAtJsonPath(data, path)).toEqual({ found: true, value: "target" });
    expect(getAtJsonPath(data, `$.${path}`)).toEqual({ found: true, value: "target" });
    expect(getAtJsonPath(data, "parts[5].text")).toEqual({ found: false });
  });

  it("rejects malformed JSON paths", () => {
    expect(() => parseJsonPath("block..text")).toThrow(RangeError);
    expect(() => parseJsonPath("parts[abc]")).toThrow(RangeError);
    expect(() => parseJsonPath('parts["unterminated]')).toThrow(RangeError);
  });
});

describe("record data truncation and field slicing", () => {
  it("truncates oversized strings without splitting surrogate pairs and reconstructs full text via slices", () => {
    const repeated = "😀".repeat(60); // 120 UTF-16 code units
    const data: Json = { nested: { content: repeated, short: "ok" } };
    const { data: truncated, truncatedPaths } = truncateRecordData(data, { maxStringLength: 35, maxTotalChars: 260 });

    expect(truncatedPaths).toHaveLength(1);
    const info = truncatedPaths[0]!;
    expect(info.path).toBe("nested.content");
    expect(info.length).toBe(repeated.length);
    // 35 code units would split the 18th emoji; unicode-safe slicing backs off to 34.
    expect(info.shown).toBe(34);
    expect((truncated as { nested: { short: string } }).nested.short).toBe("ok");

    let rebuilt = "";
    let offset: number | null = 0;
    while (offset !== null) {
      const slice = sliceRecordField(data, info.path, { offset, limit: 35 });
      rebuilt += slice.text;
      offset = slice.nextOffset;
    }
    expect(rebuilt).toBe(repeated);
  });

  it("advances past a surrogate pair when slice limit is 1 instead of looping forever", () => {
    const data: Json = { emoji: "😀😀" };
    const first = sliceRecordField(data, "emoji", { offset: 0, limit: 1 });
    expect(first).toEqual({ totalLength: 4, offset: 0, text: "😀", hasMore: true, nextOffset: 2 });
    const second = sliceRecordField(data, "emoji", { offset: first.nextOffset!, limit: 1 });
    expect(second).toEqual({ totalLength: 4, offset: 2, text: "😀", hasMore: false, nextOffset: null });
  });

  it("enforces a shared maxTotalChars budget across multiple records without maxStringLength inflation", () => {
    const records: Json[] = [
      { body: "a".repeat(300) },
      { body: "b".repeat(300) },
      { body: "c".repeat(300), tiny: "ok" },
    ];
    const results = truncateRecords(records, { maxStringLength: 2000, maxTotalChars: 350 });
    expect(results[0]!.truncatedPaths).toEqual([]);
    expect(results[1]!.truncatedPaths).toEqual([{ path: "body", length: 300, shown: 50 }]);
    expect(results[2]!.truncatedPaths).toEqual([{ path: "body", length: 300, shown: 0 }]);
    // Short trailing string ("ok") is never inflated into a longer truncation marker.
    expect((results[2]!.data as { tiny: string }).tiny).toBe("ok");
  });
});

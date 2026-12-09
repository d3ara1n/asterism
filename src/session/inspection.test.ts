import { describe, expect, it } from "vitest";
import type { Json } from "@asterism-app/sdk/contracts";
import {
  createSearchMatcher, formatJsonPath, getAtJsonPath, parseJsonPath,
  searchRecordData, sliceRecordField, truncateRecordData,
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
    const { data: truncated, truncatedPaths } = truncateRecordData(data, { maxStringLength: 35, maxTotalChars: 200 });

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

  it("enforces the total character budget across sibling fields", () => {
    const data: Json = { first: "a".repeat(80), second: "b".repeat(80) };
    const { truncatedPaths } = truncateRecordData(data, { maxStringLength: 100, maxTotalChars: 100 });
    expect(truncatedPaths).toEqual([{ path: "second", length: 80, shown: 20 }]);
  });
});

describe("record data search", () => {
  it("matches case-insensitively by default, supports case-sensitive and regex modes, and bounds matches", () => {
    const data: Json = {
      title: "Architecture Discussion",
      items: [
        { text: "We decided to keep session sleep automatic." },
        { text: "Another mention of SESSION lifecycle rules." },
        { text: "Third session mention should be capped." },
      ],
    };

    const hits = searchRecordData(data, createSearchMatcher("session"), { maxMatchesPerRecord: 2, snippetRadius: 15 });
    expect(hits).toHaveLength(2);
    expect(hits[0]!.jsonPath).toBe("items[0].text");
    expect(hits[0]!.snippet).toContain("session");
    expect(hits[1]!.jsonPath).toBe("items[1].text");

    const sensitive = searchRecordData(data, createSearchMatcher("SESSION", { caseSensitive: true }));
    expect(sensitive.map(hit => hit.jsonPath)).toEqual(["items[1].text"]);

    const regex = searchRecordData(data, createSearchMatcher("keep\\s+session\\s+\\w+", { regex: true }));
    expect(regex.map(hit => hit.jsonPath)).toEqual(["items[0].text"]);

    expect(() => createSearchMatcher("[unclosed", { regex: true })).toThrow(RangeError);
  });
});

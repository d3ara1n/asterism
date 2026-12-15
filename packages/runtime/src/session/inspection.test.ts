import { describe, expect, it } from "vitest";
import type { Json } from "@asterism-app/sdk/contracts";
import { createSearchMatcher, formatJsonPath, searchRecordData } from "./inspection.ts";

describe("JSON path formatting", () => {
  it("formats nested identifiers, array indices, and special keys", () => {
    expect(formatJsonPath(["parts", 0, "a.b", 0, "quote\"key"])).toBe('parts[0]["a.b"][0]["quote\\"key"]');
    expect(formatJsonPath([])).toBe("$");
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

import { describe, expect, it } from "vitest";

import { entryPath, listToModel, sortEntries } from "./list-entries.ts";

describe("directory list entries", () => {
  it("groups directories before files and special entries, in natural name order", () => {
    const sorted = sortEntries([
      { name: "file10.ts", type: "file" }, { name: "link", type: "other" }, { name: "src", type: "directory" },
      { name: "file2.ts", type: "file" }, { name: "Docs", type: "directory" },
    ]);
    expect(sorted.map(entry => entry.name)).toEqual(["Docs", "src", "file2.ts", "file10.ts", "link"]);
  });

  it("joins entry names to the listed directory without duplicating the root or separators", () => {
    expect(entryPath(".", "README.md")).toBe("README.md");
    expect(entryPath("src", "main.ts")).toBe("src/main.ts");
    expect(entryPath("src/", "main.ts")).toBe("src/main.ts");
  });

  it("projects directory listings with one shared FileRef source, distinct entry types, and truncation notes", () => {
    const source = { sessionId: "s1", id: "dir1", kind: "asterism.builtin/directory" };
    const text = listToModel({
      path: "src",
      entries: [
        { name: "sub", type: "directory" },
        { name: "a.ts", type: "file", ref: { source, locator: { path: "src/a.ts" } } },
        { name: "b.ts", type: "file", ref: { source, locator: { path: "src/b.ts" } } },
        { name: "link", type: "other" },
      ],
      truncated: true,
    });
    expect(text).toBe([
      '"src" · 4 entries · truncated',
      `FileRef for each file entry: source=${JSON.stringify(source)}, locator.path="src/" + entry name`,
      'dir "sub"',
      'file "a.ts"',
      'file "b.ts"',
      'other "link"',
      "Listing stopped at the 500-entry limit.",
    ].join("\n"));
    expect(text.split('"sessionId":"s1"')).toHaveLength(2);
    expect(listToModel({ path: ".", entries: [], truncated: false })).toBe('"." · 0 entries\nEmpty directory.');
  });
});

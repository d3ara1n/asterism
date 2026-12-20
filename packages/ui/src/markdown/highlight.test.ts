import { expect, it } from "vitest";
import { sourceHighlighter, sourceParts } from "./highlight";

it("colors an unfinished Mermaid diagram in both schemes without changing the copyable source", async () => {
  const code = "flowchart LR\r\n\r\n  A[开始] --> B[未闭合的节点\n";
  const parts = sourceParts(code, await sourceHighlighter("mermaid"));
  expect(parts.map(part => typeof part === "string" ? part : part.content).join("")).toBe(code);
  for (const scheme of ["light", "dark"]) {
    const colors = parts.flatMap(part => typeof part === "string" ? [] : part.htmlStyle?.[`--token-${scheme}`] ?? []);
    expect(new Set(colors).size).toBeGreaterThan(1);
  }
});

it("leaves an unrecognized plugin language readable as literal source", async () => {
  const code = "<p>**literal**</p>\n```\n";
  expect(sourceParts(code, await sourceHighlighter("unregistered-preview-language"))).toEqual([code]);
});

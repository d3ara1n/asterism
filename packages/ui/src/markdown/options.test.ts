import { visit } from "comark/utils";
import { describe, expect, it } from "vitest";
import { createMessageParser } from "./options";

describe("Markdown components", () => {
  it("keeps completed steps grouped when another paragraph streams in", async () => {
    const parse = createMessageParser();
    const source = "::steps\n### Install\nRun the installer.\n::\n\nAfterwards\n\nContinue";
    await parse(source, { streaming: true });
    const live = await parse(source + " here", { streaming: true });
    const final = await parse(source + " here");
    for (const document of [live, final]) {
      const groups: string[] = [];
      visit(document, node => Array.isArray(node) && node[0] === "steps", node => {
        const first = node[2];
        if (Array.isArray(first) && first[0]) groups.push(first[0]);
      });
      expect(groups).toEqual(["step"]);
    }
  });

  it("keeps chart diagnostics on the affected block without dropping the source", async () => {
    const doc = await createMessageParser()("::chart\nNot a table\n::");
    const chart = doc.nodes.find(node => Array.isArray(node) && node[0] === "chart");
    expect(chart).toMatchObject(["chart", { diagnostic: expect.any(String) }, "Not a table"]);
  });

  it("keeps a generated task checkbox and a reference link inside a card", async () => {
    const parse = createMessageParser();
    const doc = await parse("::card\n- [x] [source](resource:abc/path#2)\n::");
    const controls: unknown[] = [];
    visit(doc, node => Array.isArray(node) && (node[0] === "input" || node[0] === "a"), node => {
      if (Array.isArray(node)) controls.push(node[0] === "input" ? node[1].type : node[1].href);
    });
    expect(controls).toEqual(["checkbox", "resource:abc/path#2"]);
  });
});

it("keeps resource image destinations distinct from ordinary links after Markdown sanitization", async () => {
  const doc = await createMessageParser()("![capture](resource:agent/records/38/parts/2) ![design](resource:dir/a%20b.png)");
  const sources: unknown[] = [];
  visit(doc, node => Array.isArray(node) && node[0] === "img", node => {
    if (Array.isArray(node)) sources.push(node[1].src);
  });
  expect(sources).toEqual(["resource:agent/records/38/parts/2", "resource:dir/a%20b.png"]);
});

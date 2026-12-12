import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import remend from "remend";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { describe, expect, it } from "vitest";
import { deferPendingFence, finishFenceLine, remarkDrainingFences, streamRemend } from "./fences";
import { markdownOptions } from "./options";

const parser = unified().use(remarkParse).use(markdownOptions.remarkPlugins).use(remarkRehype);

function closedBlocks(source: string): string[] {
  const tree = parser.runSync(parser.parse(source));
  const blocks: string[] = [];
  visit(tree, "element", node => {
    if (node.tagName === "code" && node.properties.dataFenceState === "closed") {
      const body = node.children[0];
      if (body?.type === "text") blocks.push(body.value);
    }
  });
  return blocks;
}

describe("explicit Markdown fences", () => {
  it("keeps an open preview pending only while its closing fence is still queued", () => {
    const prefix = "```widget\nabc";
    function stateAtEnd(final: string, visible = prefix) {
      const processor = unified().use(remarkParse).use(markdownOptions.remarkPlugins)
        .use(remarkDrainingFences(final)).use(remarkRehype);
      const states: unknown[] = [];
      visit(processor.runSync(processor.parse(visible)), "element", node => {
        if (node.tagName === "code") states.push(node.properties.dataFenceState);
      });
      return states;
    }
    expect(stateAtEnd(prefix + "def\n```")).toEqual(["pending"]);
    expect(stateAtEnd(prefix)).toEqual(["open"]);
    const mixed = prefix + "\n```\n\n```widget\nother";
    for (const suffix of ["", "\n", "\n`", "\n``", "\n```"]) {
      expect(stateAtEnd(mixed, remend(prefix + suffix, streamRemend))).toEqual(["pending"]);
    }
    expect(stateAtEnd(prefix + "def\n```\n\n" + prefix)).toEqual(["open"]);
  });

  it("keeps identical bodies independent, including an unclosed block at EOF", () => {
    const source = "```widget\nsame\n```\n\n```widget\nsame";
    expect(closedBlocks(source)).toEqual(["same\n"]);
    expect(closedBlocks(source + "\n```")).toEqual(["same\n", "same\n"]);
  });

  it("uses parser boundaries for nested fences and shorter runs inside code", () => {
    const source = "> ````mermaid\n> graph TD\n> ```\n> ````\n\n- ~~~widget\n  hello\n  ~~~~";
    expect(closedBlocks(source)).toEqual(["graph TD\n```\n", "hello\n"]);
  });

  it("waits for the whole line before a smoothed prefix can close a block", () => {
    const pending = "```widget\nabc\n```more\n```  ";
    for (let end = 1; end <= pending.length; end++) {
      const prefix = pending.slice(0, end);
      expect(closedBlocks(remend(prefix, streamRemend))).toEqual([]);
      expect(closedBlocks(deferPendingFence(prefix))).toEqual([]);
    }
    const body = ["abc\n```more\n"];
    expect(closedBlocks(remend(pending + "\n", streamRemend))).toEqual(body);
    expect(closedBlocks(remend(finishFenceLine(pending), streamRemend))).toEqual(body);
  });

  it("does not promote a cancelled open fence to a completed preview", () => {
    const partial = "> ~~~widget\n> partial\n> ~~";
    expect(closedBlocks(remend(finishFenceLine(partial), streamRemend))).toEqual([]);
    expect(closedBlocks(remend(partial + "~", streamRemend))).toEqual([]);
    expect(closedBlocks(remend(partial + "~\n", streamRemend))).toEqual(["partial\n"]);
  });
});

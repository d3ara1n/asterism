import type { MarkdownDocument } from "comark";
import { resolveAttributes, visit } from "comark/utils";
import { describe, expect, it } from "vitest";
import { createMessageParser } from "./options";

function closedBlocks(document: MarkdownDocument): string[] {
  const blocks: string[] = [];
  visit(document, node => Array.isArray(node) && node[0] === "custom-fence", node => {
    if (!Array.isArray(node)) return;
    const props = resolveAttributes(node[1], { frontmatter: {}, meta: {}, data: {}, props: {} }, { parseJson: true });
    if (props.closed && typeof props.code === "string") blocks.push(props.code);
  });
  return blocks;
}

describe("explicit Markdown fences", () => {
  it("keeps nested diagrams inside their container without a custom renderer", async () => {
    const parse = createMessageParser();
    const doc = await parse("> ```mermaid\n> flowchart LR\n> A-->B\n> ```");
    const diagrams: unknown[] = [];
    visit(doc, node => Array.isArray(node) && node[0] === "pele", node => {
      if (Array.isArray(node)) diagrams.push(node[1].content);
    });
    expect(diagrams).toEqual(["flowchart LR\nA-->B\n"]);
  });

  it("requires a real closing fence inside a component, not a component's attributes or automatic closer", async () => {
    const parse = createMessageParser(["widget", "mermaid"]);
    const source = "::card\n```widget\nhello";
    expect(closedBlocks(await parse(source, { streaming: true }))).toEqual([]);
    expect(closedBlocks(await parse(source + "\n```\n::"))).toEqual(["hello\n"]);
    expect(closedBlocks(await parse('::pre{language="widget" fence="closed"}\n`hello`\n::'))).toEqual([]);
  });

  it("keeps identical bodies independent, including an unclosed block at EOF", async () => {
    const parse = createMessageParser(["widget", "mermaid"]);
    const source = "```widget\nsame\n```\n\n```widget\nsame";
    expect(closedBlocks(await parse(source))).toEqual(["same\n"]);
    expect(closedBlocks(await parse(source + "\n```"))).toEqual(["same\n", "same\n"]);
  });

  it("uses parser boundaries for nested fences and shorter runs inside code", async () => {
    const parse = createMessageParser(["widget", "mermaid"]);
    const source = "> ````mermaid\n> graph TD\n> ```\n> ````\n\n- ~~~widget\n  hello\n  ~~~~";
    expect(closedBlocks(await parse(source))).toEqual(["graph TD\n```\n", "hello\n"]);
  });

  it("does not commit a closing line until a newline or the final parse", async () => {
    const parse = createMessageParser(["widget", "mermaid"]);
    const source = "```widget\nabc\n```more\n```  ";
    for (let end = 1; end <= source.length; end++) {
      expect(closedBlocks(await parse(source.slice(0, end), { streaming: true }))).toEqual([]);
    }
    expect(closedBlocks(await parse(source, { streaming: false }))).toEqual(["abc\n```more\n"]);
  });

  it("does not promote a cancelled open fence to a completed preview", async () => {
    const parse = createMessageParser(["widget", "mermaid"]);
    const partial = "> ~~~widget\n> partial\n> ~~";
    expect(closedBlocks(await parse(partial))).toEqual([]);
    expect(closedBlocks(await parse(partial + "~", { streaming: true }))).toEqual([]);
    expect(closedBlocks(await parse(partial + "~\n", { streaming: true }))).toEqual(["partial\n"]);
  });
});

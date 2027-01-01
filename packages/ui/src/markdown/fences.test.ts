import type { MarkdownDocument } from "comark";
import { resolveAttributes, textContent, visit } from "comark/utils";
import { describe, expect, it } from "vitest";
import { createMessageParser } from "./options";
import { markdownInput } from "./frame";

function previews(document: MarkdownDocument) {
  const blocks: Record<string, unknown>[] = [];
  visit(document, node => Array.isArray(node) && node[0] === "custom-fence", node => {
    if (!Array.isArray(node)) return;
    blocks.push(resolveAttributes(node[1], { frontmatter: {}, meta: {}, data: {}, props: {} }, { parseJson: true }));
  });
  return blocks;
}

function closedBlocks(document: MarkdownDocument) {
  return previews(document).filter(block => block.status === "complete").map(block => block.code);
}

describe("explicit Markdown fences", () => {
  it("skips intermediate live revisions but submits a real closing fence at EOF for final parsing", async () => {
    const parse = createMessageParser(["widget"]);
    const start = { source: "```widget\n", streaming: true, parse, pending: true };
    const first = parse(start.source, { streaming: true });
    const source = start.source + "hello\n```";
    expect(markdownInput(start, start.source + "he", true, parse)).toBe(start);
    await first;
    const latest = markdownInput({ ...start, pending: false }, source, true, parse);
    const live = parse(latest.source, { streaming: latest.streaming });
    const final = markdownInput(latest, source, false, parse);
    const saved = parse(final.source, { streaming: final.streaming });
    expect(previews(await live)).toEqual([{ language: "widget", status: "streaming" }]);
    expect(closedBlocks(await saved)).toEqual(["hello\n"]);
  });

  it("uses a changed fence vocabulary even while a live parse has the same text", async () => {
    const source = "```widget\npreview\n```\n";
    const input = markdownInput({ source, streaming: true, parse: createMessageParser(), pending: true },
      source, true, createMessageParser(["widget"]));
    expect(closedBlocks(await input.parse(input.source, { streaming: input.streaming }))).toEqual(["preview\n"]);
  });

  it("keeps unfinished diagrams as source and releases each closed diagram independently", async () => {
    const parse = createMessageParser();
    const first = "flowchart LR\nA --> B[unfinished\n";
    const second = "flowchart LR\nA --> B\n";
    const source = "```mermaid\n" + first + "```\n\n```mermaid\n" + second + "```";
    function diagrams(doc: MarkdownDocument) {
      return doc.nodes.flatMap(node => Array.isArray(node) && node[0] === "pele"
        ? [[node[1].content, node[1].status]] : []);
    }
    expect(diagrams(await parse(source, { streaming: true }))).toEqual([[first, "complete"], [second, "streaming"]]);
    expect(diagrams(await parse(source))).toEqual([[first, "complete"], [second, "complete"]]);
  });

  it("keeps nested diagrams inside their container without a custom renderer", async () => {
    const parse = createMessageParser();
    const doc = await parse("> ```mermaid\n> flowchart LR\n> A-->B\n> ```");
    const diagrams: unknown[] = [];
    visit(doc, node => Array.isArray(node) && node[0] === "pele", node => {
      if (Array.isArray(node)) diagrams.push(node[1].content);
    });
    expect(diagrams).toEqual(["flowchart LR\nA-->B\n"]);
  });

  it("withholds a live body healed by a card closer and exposes the actual interrupted source at EOF", async () => {
    const parse = createMessageParser(["widget"]);
    const source = "::card\n```widget\nhello";
    expect(previews(await parse(source, { streaming: true }))).toEqual([{ language: "widget", status: "streaming" }]);
    expect(previews(await parse(source))).toEqual([{ language: "widget", status: "incomplete", code: "hello" }]);
    expect(closedBlocks(await parse(source + "\n```\n::"))).toEqual(["hello\n"]);
    expect(previews(await parse('::pre{language="widget" fence="closed"}\n`hello`\n::'))).toEqual([]);
  });

  it("does not publish a preview when inline healing supplies a list fence delimiter", async () => {
    const parse = createMessageParser(["widget"]);
    const source = "- ```widget\n  hello\n  ";
    for (const suffix of ["", "``", "```"]) {
      const [block] = previews(await parse(source + suffix, { streaming: true }));
      expect(block?.status).toBe("streaming");
      expect(block).not.toHaveProperty("code");
    }
    expect(closedBlocks(await parse(source + "```\n\nMore", { streaming: true }))).toEqual(["hello\n"]);
  });

  it("leaves code groups as source and restores previews in the next layout container", async () => {
    const parse = createMessageParser(["widget"]);
    const source = "::code-group\n```widget [demo]\nsample\n```\n::\n\n::tabs\n:::tabs-item{label=\"Preview\"}\n```widget\nlive\n```\n:::\n::";
    const document = await parse(source);
    const code: string[] = [];
    visit(document, node => Array.isArray(node) && node[0] === "pre", node => {
      code.push(textContent(node));
    });
    expect(code).toEqual(["sample"]);
    expect(closedBlocks(document)).toEqual(["live\n"]);
  });

  it("preserves diagram and math source in code groups that only accept pre nodes", async () => {
    const doc = await createMessageParser()("::code-group\n```mermaid [graph]\ngraph LR\n```\n```math [formula]\nx^2\n```\n::");
    const sources: string[] = [];
    visit(doc, node => Array.isArray(node) && node[0] === "pre", node => { sources.push(textContent(node)); });
    expect(sources).toEqual(["graph LR", "x^2"]);
  });

  it("does not mount a preview from an example nested in a Markdown file", async () => {
    const parse = createMessageParser(["widget"]);
    const document = await parse("::files\n````md [demo.md]\n```widget\nexample\n```\n````\n::");
    expect(previews(document)).toEqual([]);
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

import type { ElementNode } from "comark";
import { applyNodeTransforms, visit } from "comark/utils";
import { describe, expect, it } from "vitest";
import { scopedAnchors } from "./anchors";
import { createMessageParser } from "./options";

const scope = scopedAnchors("message-A-", "Return");
function scoped(node: ElementNode, parent?: ElementNode) {
  return applyNodeTransforms(scope, node, node[1], { frontmatter: {}, meta: {}, data: {}, props: {} }, parent)?.props ?? node[1];
}

describe("Markdown navigation", () => {
  it("scopes both footnote directions and accessible descriptions to one document", () => {
    const reference = scoped(["a", { id: "fnref-1", href: "#fn-1" }], ["sup", { class: "footnote-ref" }]);
    const label = scoped(["h2", { id: "footnotes" }], ["section", { class: "footnotes" }]);
    const footnote = scoped(["li", { id: "fn-1" }]);
    const back = scoped(["a", { href: "#fnref-1", class: "footnote-backref" }]);
    expect(footnote.id).toBe("message-A-fn-1");
    expect(reference.href).toBe("#" + footnote.id);
    expect(reference["aria-describedby"]).toBe(label.id);
    expect(back.href).toBe("#" + reference.id);
    expect(back["aria-label"]).toBe("Return");
    expect(scoped(["a", { href: "https://example.com/#part" }]).href).toBe("https://example.com/#part");
  });

  it("preserves literal percent-encoded fragment IDs", () => {
    const id = "fn-%E8%AF%B4%E6%98%8E";
    expect(scoped(["li", { id }]).id).toBe("message-A-" + id);
    expect(scoped(["a", { href: "#" + id }]).href).toBe("#message-A-" + id);
  });

  it("preserves reference destinations through streaming and final parsing", async () => {
    const parse = createMessageParser();
    const destinations = ["resource:abc/src/main.ts#2-9", "agent:A%20B", "model:provider/a%2Fb", "skill:review/SKILL.md"];
    const source = destinations.map(url => `[ref:detail](${url})`).join(" ");
    for (const streaming of [true, false]) {
      const links: unknown[] = [];
      visit(await parse(source, { streaming }), node => Array.isArray(node) && node[0] === "a", node => {
        if (Array.isArray(node) && node[0]) links.push(scoped(node).href);
      });
      expect(links).toEqual(destinations);
    }
  });
});

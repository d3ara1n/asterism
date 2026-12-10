import { describe, expect, it } from "vitest";
import { isCodeBlockComplete } from "./code-complete";

describe("isCodeBlockComplete", () => {
  const fullMarkdown = [
    "Here is a preview:",
    "",
    "```widget",
    "<div id=\"app\"></div>",
    "<script>",
    "const total = 42;",
    "document.getElementById('app').textContent = String(total);",
    "</script>",
    "```",
  ].join("\n");

  const fullCode = [
    "<div id=\"app\"></div>",
    "<script>",
    "const total = 42;",
    "document.getElementById('app').textContent = String(total);",
    "</script>",
    "",
  ].join("\n");

  it("returns false while Streamdown is still draining a truncated prefix of the block", () => {
    const truncated = "<div id=\"app\"></div>\n<script>\nconst total = ";
    expect(isCodeBlockComplete(fullMarkdown, truncated)).toBe(false);
  });

  it("returns true once the revealed block matches the complete closed fence body", () => {
    expect(isCodeBlockComplete(fullMarkdown, fullCode)).toBe(true);
    expect(isCodeBlockComplete(fullMarkdown, fullCode.trimEnd())).toBe(true);
  });

  it("supports tilde fences, indented fences, and blockquote fences", () => {
    const indented = [
      "- item",
      "  ~~~widget",
      "  <p>ok</p>",
      "  ~~~",
    ].join("\n");
    expect(isCodeBlockComplete(indented, "<p>ok</p>\n")).toBe(true);
    expect(isCodeBlockComplete(indented, "<p>o")).toBe(false);

    const quoted = [
      "> ```mermaid",
      "> graph TD",
      "> A --> B",
      "> ```",
    ].join("\n");
    expect(isCodeBlockComplete(quoted, "graph TD\nA --> B\n")).toBe(true);
  });

  it("eventually completes unclosed fences at EOF when generation was cancelled", () => {
    const cancelled = "```widget\n<div>partial</div>";
    expect(isCodeBlockComplete(cancelled, "<div>par")).toBe(false);
    expect(isCodeBlockComplete(cancelled, "<div>partial</div>")).toBe(true);
  });
});

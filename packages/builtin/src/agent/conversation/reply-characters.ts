import { marked } from "marked";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Count text leaves once, not their enclosing Markdown or an inline widget's source. */
export function replyCharacters(markdown: string): number {
  let count = 0;
  marked.walkTokens(marked.lexer(markdown), token => {
    if (token.type === "text" && token.tokens) return;
    if (token.type === "code" && token.lang?.split(/\s/u)[0]?.toLowerCase() === "widget") return;
    if (token.type !== "text" && token.type !== "escape" && token.type !== "codespan" && token.type !== "code") return;
    for (const { segment } of graphemes.segment(token.text)) {
      if (segment.trim()) count++;
    }
  });
  return count;
}

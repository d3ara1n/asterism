import { marked, type Token } from "marked";

type Style = "strong" | "em" | "code" | "del";
interface Span { text: string; style?: Style }

/** Keep the user's source verbatim except for blocks containing an actual interactive preview. */
export function originalInput(source: string) {
  let rich = false;
  const text = marked.lexer(source).map(token => {
    let widget = false;
    marked.walkTokens([token], child => {
      if (child.type === "code" && child.lang?.match(/^[^\s[{]+/u)?.[0]?.toLowerCase() === "widget") widget = true;
    });
    if (!widget) return token.raw;
    rich = true;
    return islandMessage(token.raw).spans.map(span => span.text).join("");
  }).join("");
  return { text: rich ? text : source, rich };
}

/** Only text leaves enter the island. Rich blocks, images and link destinations belong in the workbench. */
export function islandMessage(markdown: string) {
  const spans: Span[] = [];
  let rich = false;
  function visit(token: Token, style?: Style) {
    const children = (tokens: Token[] = [], next = style) => {
      for (const child of tokens) visit(child, next);
    };
    switch (token.type) {
      case "space": case "br": case "hr": spans.push({ text: "\n" }); break;
      case "heading": case "paragraph": case "blockquote": case "list_item":
        children(token.tokens, token.type === "heading" ? "strong" : style);
        spans.push({ text: "\n" });
        break;
      case "list":
        for (const [index, item] of token.items.entries()) {
          spans.push({ text: token.ordered ? `${Number(token.start) + index}. ` : "• " });
          visit(item, style);
        }
        break;
      case "strong": case "em": case "del": children(token.tokens, token.type); break;
      case "codespan": spans.push({ text: token.text, style: "code" }); break;
      case "link": children(token.tokens); rich = true; break;
      case "text": case "escape":
        if (token.type === "text" && token.tokens) children(token.tokens);
        else spans.push({ text: token.text, style });
        break;
      case "def": break;
      default: rich = true;
    }
  }
  for (const token of marked.lexer(markdown)) {
    // Comark components are not part of the basic Markdown grammar.
    if (/^\s*::+[a-z]/imu.test(token.raw)) rich = true;
    else visit(token);
  }
  return { spans, rich, line: spans.map(span => span.text).join("").replace(/\s+/gu, " ").trim() };
}

import { marked, type Token, type Tokens } from "marked";

export function isWidgetFence(token: Token) {
  return token.type === "code" && token.lang?.trim().match(/^[^\s[{]+/u)?.[0]?.toLowerCase() === "widget";
}

/** Keep the user's source verbatim except for blocks containing an actual interactive preview. */
export function originalInput(source: string) {
  if (!/widget/iu.test(source)) return { text: source, rich: false };
  let rich = false;
  const text = marked.lexer(source).map(token => {
    let widget = false;
    marked.walkTokens([token], child => {
      if (isWidgetFence(child)) widget = true;
    });
    if (!widget) return token.raw;
    rich = true;
    return plainText(token);
  }).join("");
  return { text: rich ? text : source, rich };
}

/** Only the compact line needs a text projection. Never expose fenced bodies or link targets. */
function plainText(token: Token): string {
  const join = (tokens: Token[] = []) => tokens.map(plainText).join("");
  switch (token.type) {
    case "space": case "br": case "hr": return "\n";
    case "heading": case "paragraph": case "blockquote": case "list_item": return join(token.tokens) + "\n";
    case "list": return token.items.map((item: Tokens.ListItem, index: number) =>
      (token.ordered ? `${Number(token.start) + index}. ` : "• ") + plainText(item)).join("");
    case "table": return [token.header, ...token.rows].map(row => row.map((cell: Tokens.TableCell) => join(cell.tokens)).join(" · ")).join("\n");
    case "strong": case "em": case "del": case "link": return join(token.tokens);
    case "text": return token.tokens ? join(token.tokens) : token.text;
    case "codespan": case "escape": return token.text;
    default: return "";
  }
}

export function islandLine(markdown: string) {
  const line = /^[\p{L}\p{M}\p{N}\p{Zs}.,!?]*$/u.test(markdown) ? markdown
    : marked.lexer(markdown).map(token => /^\s*::+[a-z]/imu.test(token.raw) ? "" : plainText(token)).join("");
  return line.replace(/\s+/gu, " ").trim();
}

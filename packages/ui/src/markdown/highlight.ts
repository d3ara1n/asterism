import { getHighlighterIfLoaded, getSharedHighlighter, type DiffsHighlighter, type ThemedToken } from "@pierre/diffs";
import { codeViewThemeOptions } from "../code-theme";

const { theme: themes, preferredHighlighter } = codeViewThemeOptions;

/** Use the same grammar and palette for parsed fences and source shown by a preview. */
export function sourceHighlighter(language: string) {
  const lang = language.toLowerCase();
  const bind = (shared: DiffsHighlighter) => ({
    // The workbench and the share sheet can use different schemes in the same window.
    codeToTokens: (code: string) => shared.codeToTokens(code, {
      lang, themes, defaultColor: false, cssVariablePrefix: "--token-",
    }),
  });
  const loaded = getHighlighterIfLoaded({ theme: themes, lang });
  if (loaded) return bind(loaded);
  return getSharedHighlighter({ themes: Object.values(themes), langs: [lang], preferredHighlighter })
    .then(bind, () => undefined); // Unknown fence languages remain readable as plain code.
}

export const markdownShiki = { themes, highlighter: sourceHighlighter };

/** Comark copies textContent. Preserve the original separators between styled
 * runs, including empty lines, CRLF pairs and the final line ending. */
export function sourceParts(code: string, highlighter: Awaited<ReturnType<typeof sourceHighlighter>>) {
  if (!highlighter) return [code];
  let lines: ThemedToken[][];
  try {
    lines = highlighter.codeToTokens(code).tokens;
  } catch {
    // As with ordinary fences, a grammar failure must leave the source readable.
    return [code];
  }
  const parts: (string | ThemedToken)[] = [];
  let end = 0;
  for (const line of lines) {
    for (const token of line) {
      if (!token.content) continue;
      if (token.offset > end) parts.push(code.slice(end, token.offset));
      parts.push(token);
      end = token.offset + token.content.length;
    }
  }
  if (end < code.length) parts.push(code.slice(end));
  return parts;
}

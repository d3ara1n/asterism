import type { ComarkPlugin } from "comark";

/** A final run can still gain a suffix that makes it part of the code body. */
export function deferPendingFence(text: string): string {
  const start = Math.max(text.lastIndexOf("\n"), text.lastIndexOf("\r")) + 1;
  return /^[ \t>]*(?:`{3,}|~{3,})[ \t]*$/u.test(text.slice(start)) ? text.slice(0, start) : text;
}

/** SDK renderers own their languages before code highlighting or formula typesetting.
 * Pele identifies its fences during tokenization. Emit a Comark block for those tokens
 * as well, since the generic token fallback only runs at the document root. */
export function codeFences(languages: readonly string[]): ComarkPlugin {
  return {
    name: "code-fences",
    markdownItPost({ tokens, markdown }) {
      let lines: string[] | undefined;
      for (const token of tokens) {
        if (!token.map || (token.type !== "fence" && token.type !== "pele")) continue;
        const diagram = token.type === "pele";
        const language = diagram ? token.attrGet("language") : token.info.trim().match(/^[^\s[{]+/u)?.[0];
        if (!language || !languages.includes(language.toLowerCase())) {
          if (diagram) token.type = "mdc_block_shorthand";
          continue;
        }
        // The parser's line range includes both delimiters, but the body includes neither.
        const [start, end] = token.map;
        lines ??= markdown.split(/\r\n?|\n/u);
        const bodyLines = token.content.match(/\n/gu)?.length ?? 0;
        const closed = end - start === bodyLines + 2 && (!token.content || token.content.endsWith("\n"))
          && lines[end - 1].trimEnd().endsWith(token.markup);
        token.type = "mdc_block_shorthand";
        token.tag = "custom-fence";
        token.attrs = [["language", language], [":code", JSON.stringify(token.content)], [":closed", String(closed)]];
      }
    },
  };
}

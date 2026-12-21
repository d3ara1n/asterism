import { autoCloseMarkdown, type ComarkPlugin } from "comark";

const sourceContainers = new Set(["code-group", "files", "file-tree"]);

/** Each serialized parser pairs the original Markdown tail with its tokens.
 * Auto-completion can insert closing delimiters, including inside a list. */
export function codeFences(languages: readonly string[]) {
  let input: { source: string; streaming: boolean } | undefined;
  function autoClose(source: string, streaming = false) {
    input = { source, streaming };
    return streaming ? autoCloseMarkdown(source, { htmlTags: false, math: true, bracketMath: true }) : source;
  }
  const plugin: ComarkPlugin = {
    name: "code-fences",
    markdownItPost({ tokens }) {
      // File previews reuse plugins but parse their own documents without this autoClose hook.
      const message = input;
      input = undefined;
      let lines: string[] | undefined;
      let sourceDepth = 0;
      for (const token of tokens) {
        if ((token.type === "mdc_block_open" || token.type === "mdc_block_close") && sourceContainers.has(token.tag)) {
          sourceDepth += token.nesting;
          continue;
        }
        if (!token.map || (token.type !== "fence" && token.type !== "pele")) continue;
        const diagram = token.type === "pele";
        const language = diagram ? token.attrGet("language") : token.info.trim().match(/^[^\s[{]+/u)?.[0];
        // A source container needs ordinary fences before Pele and math turn them into non-code nodes.
        if (sourceDepth) {
          if (diagram) {
            token.type = "fence";
            token.tag = "code";
            token.info = [language, token.info].filter(Boolean).join(" ");
            token.attrs = null;
          } else if (language === "math") token.info = token.info.replace("math", "tex");
          continue;
        }
        // Comark's generic Pele token fallback only runs at the document root.
        if (diagram) token.type = "mdc_block_shorthand";
        if (!message || !language) continue;
        const custom = languages.includes(language.toLowerCase());
        if (!custom && !diagram) continue;
        // The token range includes both delimiters. During streaming a real closer
        // must also have a line ending: a suffix can still turn it into body text.
        const [start, end] = token.map;
        lines ??= message.source.split(/\r\n?|\n/u);
        const bodyLines = token.content.match(/\n/gu)?.length ?? 0;
        const closed = end - start === bodyLines + 2 && (!token.content || token.content.endsWith("\n"))
          && (!message.streaming || end < lines.length) && lines[end - 1]?.trimEnd().endsWith(token.markup);
        const status = closed ? "complete" : message.streaming ? "streaming" : "incomplete";
        if (!custom) {
          // A partial diagram is source in progress, not a failed render.
          token.attrSet("status", status);
          continue;
        }
        token.type = "mdc_block_shorthand";
        token.tag = "custom-fence";
        token.attrs = [["language", language], ["status", status]];
        if (status !== "streaming") token.attrs.push([":code", JSON.stringify(token.content)]);
      }
    },
  };
  return { autoClose, plugin };
}

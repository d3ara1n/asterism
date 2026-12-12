import type { StreamdownProps } from "@lobehub/streamdown";
import type { Code, Nodes, Root } from "mdast";
import type {} from "remark-parse";
import type { Plugin } from "unified";

/** The parser emits one fence token for the opener and another only for an explicit closer. */
export const remarkCodeFences: Plugin = function () {
  const data = this.data();
  (data.fromMarkdownExtensions ??= []).push({
    enter: {
      codeFencedFence(token) {
        const code = this.stack.findLast(node => node.type === "code");
        if (!code?.position) return;
        code.data ??= {};
        const properties = code.data.hProperties ??= {};
        properties.dataFenceState = token.start.line === code.position.start.line ? "open" : "closed";
      },
    },
  });
};

function visitFences(node: Nodes, visit: (code: Code) => void): void {
  if (node.type === "code" && node.data?.hProperties?.dataFenceState) visit(node);
  if ("children" in node) node.children.forEach(child => visitFences(child, visit));
}

// Streamdown parses fragments without document offsets. A possible continuation
// can keep the placeholder visible, never authorize rendering. Prefer source
// when the same body also occurs as an unterminated block.
function hasQueuedClose(final: Code[], partial: Code): boolean {
  const body = partial.value.replace(/\r\n?/gu, "\n").trimEnd();
  // A partially revealed closing run still belongs to the parser's code body.
  const prefix = body.replace(/(?:^|\n)[ \t]*(?:`+|~+)$/u, "");
  let possible = false;
  for (const code of final) {
    if (code.lang !== partial.lang) continue;
    const value = code.value.replace(/\r\n?/gu, "\n");
    if (code.data?.hProperties?.dataFenceState === "closed") {
      if (value.startsWith(prefix)) possible = true;
    } else if (value.trimEnd() === body) return false;
  }
  return possible;
}

/** A finished message can still be revealing its last block. Check the final document
 * once across all Streamdown fragments, only when a visible fence is still open. */
export function remarkDrainingFences(source: string): Plugin<[], Root> {
  let final: Code[] | undefined;
  return function () {
    return tree => visitFences(tree, code => {
      const properties = code.data?.hProperties;
      if (properties?.dataFenceState !== "open") return;
      if (!final) {
        const blocks: Code[] = [];
        visitFences(this.parse(source) as Root, block => blocks.push(block));
        final = blocks;
      }
      if (hasQueuedClose(final, code)) properties.dataFenceState = "pending";
    });
  };
}

// Only the last line can still gain a suffix that invalidates a closer. Leave matching
// length, indentation and the surrounding list or quote to the Markdown parser.
function pendingFenceStart(text: string): number {
  const start = Math.max(text.lastIndexOf("\n"), text.lastIndexOf("\r")) + 1;
  return /^[ \t>]*(?:`{3,}|~{3,})[ \t]*$/u.test(text.slice(start)) ? start : -1;
}

export function deferPendingFence(text: string): string {
  const start = pendingFenceStart(text);
  return start < 0 ? text : text.slice(0, start);
}

/** Streamdown smooths the input before running remend, so guard each revealed prefix here. */
export const streamRemend = {
  htmlTags: false,
  handlers: [{ name: "defer-pending-fence", priority: -1, handle: deferPendingFence }],
} satisfies StreamdownProps["remend"];

/** Signal a real EOF to the prefix guard even when the last fence has no line ending. */
export function finishFenceLine(text: string): string {
  return pendingFenceStart(text) < 0 ? text : `${text}\n`;
}

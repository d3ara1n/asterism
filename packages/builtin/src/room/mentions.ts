import { parseAgentUrl, referenceLinks } from "@asterism-app/sdk/contracts";
import type { RoomPart } from "./contract.ts";

/**
 * Strip fenced code blocks and inline code spans so mentions quoted inside code examples do not wake Agents.
 * Preserves newlines and non-code characters so referenceLinks can scan ordinary prose intact.
 */
export function stripMarkdownCode(text: string): string {
  const lines = text.split(/\r?\n/u);
  const proseLines: string[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of lines) {
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) fence = null;
      proseLines.push("");
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/u.exec(line);
    if (open) {
      const marker = open[1]!;
      const rest = line.slice(open[0].length);
      // CommonMark: backtick info strings cannot contain backticks.
      if (marker[0] !== "`" || !rest.includes("`")) {
        fence = { char: marker[0]!, length: marker.length };
        proseLines.push("");
        continue;
      }
    }
    proseLines.push(stripInlineCode(line));
  }
  return proseLines.join("\n");
}

function stripInlineCode(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] !== "`") {
      out += line[i]!;
      i++;
      continue;
    }
    let ticks = 1;
    while (i + ticks < line.length && line[i + ticks] === "`") ticks++;
    const delimiter = "`".repeat(ticks);
    let search = i + ticks;
    let closed = -1;
    while (search < line.length) {
      const found = line.indexOf(delimiter, search);
      if (found < 0) break;
      // Closing run must have the exact same backtick count.
      const before = found > 0 && line[found - 1] === "`";
      const after = found + ticks < line.length && line[found + ticks] === "`";
      if (!before && !after) { closed = found; break; }
      search = found + 1;
    }
    if (closed >= 0) {
      i = closed + ticks;
    } else {
      out += delimiter;
      i += ticks;
    }
  }
  return out;
}

/** Extract deduplicated `agent:<resourceId>` targets from non-code Markdown text parts in appearance order. */
export function extractAgentMentions(parts: readonly RoomPart[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    if (part.kind !== "text") continue;
    const prose = stripMarkdownCode(part.text);
    for (const link of referenceLinks(prose)) {
      const agent = parseAgentUrl(link.url);
      if (!agent || seen.has(agent.resourceId)) continue;
      seen.add(agent.resourceId);
      result.push(agent.resourceId);
    }
  }
  return result;
}

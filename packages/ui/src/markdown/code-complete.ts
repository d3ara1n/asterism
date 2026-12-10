const fenceOpenPattern = /^([ \t]*)(`{3,}|~{3,})([^`]*)$/u;

function stripBlockquotePrefix(line: string): string {
  return line.replace(/^(?:[ \t]*>[ \t]?)+/u, "");
}

function stripLeadingSpaces(line: string, maxSpaces: number): string {
  let count = 0;
  while (count < maxSpaces && count < line.length && line[count] === " ") count += 1;
  return line.slice(count);
}

function normalizeCodeBody(value: string): string {
  return value.replace(/\r\n?/gu, "\n").replace(/\n$/u, "");
}

/**
 * Extract every fenced code block's complete body from raw Markdown so Streamdown's
 * post-stream smoothing drain cannot trigger premature rendering of truncated blocks.
 */
export function extractFencedCodeBodies(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/gu, "\n").split("\n");
  const bodies: string[] = [];

  let activeChar: "`" | "~" | null = null;
  let activeLength = 0;
  let activeIndent = 0;
  let activeQuoteDepth = 0;
  let buffer: string[] = [];

  const quoteDepth = (line: string): number => {
    const stripped = stripBlockquotePrefix(line);
    return line.length - stripped.length;
  };

  for (const rawLine of lines) {
    const unquoted = stripBlockquotePrefix(rawLine);
    if (activeChar === null) {
      const match = fenceOpenPattern.exec(unquoted);
      if (!match) continue;
      const indent = match[1]!;
      const fence = match[2]!;
      const info = match[3]!;
      // CommonMark forbids backticks in the info string of backtick fences.
      if (fence[0] === "`" && info.includes("`")) continue;
      activeChar = fence[0] as "`" | "~";
      activeLength = fence.length;
      activeIndent = indent.length;
      activeQuoteDepth = quoteDepth(rawLine);
      buffer = [];
      continue;
    }

    // Closing fence: same fence character, at least as long, only trailing whitespace.
    const closingPattern = activeChar === "`"
      ? new RegExp(`^[ \\t]*\`{${activeLength},}[ \\t]*$`, "u")
      : new RegExp(`^[ \\t]*~{${activeLength},}[ \\t]*$`, "u");
    if (closingPattern.test(unquoted)) {
      bodies.push(buffer.join("\n"));
      activeChar = null;
      buffer = [];
      continue;
    }

    const contentLine = activeQuoteDepth > 0 ? unquoted : rawLine;
    buffer.push(stripLeadingSpaces(contentLine, activeIndent));
  }

  // Unclosed fence at EOF (e.g. cancelled generation): still treat the complete EOF text as the final body.
  if (activeChar !== null) {
    bodies.push(buffer.join("\n"));
  }

  return bodies;
}

/**
 * Return true once the code text currently revealed by Streamdown matches a complete
 * fenced code block in the full raw Markdown string.
 */
export function isCodeBlockComplete(rawMarkdown: string, code: string): boolean {
  const target = normalizeCodeBody(code);
  return extractFencedCodeBodies(rawMarkdown).some(body => normalizeCodeBody(body) === target);
}

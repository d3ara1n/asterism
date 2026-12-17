import { MAX_TIMEOUT_SECONDS } from "./shell.ts";

/** Separate the resource_call_text address from the tool's own input. */
export function parseResourceCallText(text: string): { id: string; tool: string; body: string } | null {
  const header = /^([^\s]+) ([^\s]+)\r?\n/.exec(text);
  return header ? { id: header[1]!, tool: header[2]!, body: text.slice(header[0].length) } : null;
}

/** Opt-in grammar for executable text. Only header lines are parsed, so source offsets and line endings stay intact. */
export function parseTimedSource(text: string): { body: string; timeout?: number } | { error: string } {
  let timeout: number | undefined;
  let start = 0;
  for (;;) {
    const end = text.indexOf("\n", start);
    if (end < 0) return { error: "Expected a mandatory -- line followed by LF or CRLF before the source." };
    const line = text.slice(start, end).replace(/\r$/, "");
    start = end + 1;
    if (line === "--") return { body: text.slice(start), timeout };
    const match = /^timeout[ \t]+(\d+(?:\.\d+)?|\.\d+)$/.exec(line);
    if (!match) return { error: "Expected timeout <seconds> or a line containing only -- before the source." };
    if (timeout !== undefined) return { error: "The timeout parameter may appear only once." };
    timeout = Number(match[1]);
    if (!(timeout > 0 && timeout <= MAX_TIMEOUT_SECONDS))
      return { error: `timeout must be greater than 0 and at most ${MAX_TIMEOUT_SECONDS} seconds.` };
  }
}

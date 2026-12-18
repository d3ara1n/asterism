/** Only the header is line-oriented. The body can be empty or contain more delimiter lines. */
export function parseWriteInput(text: string | null): { path?: string; id?: string; content: string } | null {
  if (text === null) return null;
  const header = /^(?:(path|id) ([^\r\n]+)\r?\n)?--\r?\n/.exec(text);
  if (!header) return null;
  const content = text.slice(header[0].length);
  if (header[1] === "path") return { path: header[2], content };
  if (header[1] === "id") return { id: header[2].trim(), content };
  return { content };
}

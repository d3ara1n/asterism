/**
 * Whether the `@` trigger may open after the given preceding character. An empty string means line start.
 * Latin word characters block it so addresses like `name@example.com` stay plain; CJK text, spaces,
 * punctuation and chips (object replacement character) allow it.
 */
export function referenceTriggerAllowedAfter(previous: string): boolean {
  return !/[A-Za-z0-9_]/u.test(previous);
}

/** Plain-text counterpart to the editor's suggestion match. An explicit button trigger also works after a word. */
export function referenceAtCaret(text: string, start: number, end: number, explicitFrom?: number) {
  if (start !== end) return null;
  const before = text.slice(0, start);
  const from = before.lastIndexOf("@");
  if (from < 0 || (from !== explicitFrom && !referenceTriggerAllowedAfter(before.charAt(from - 1)))) return null;
  const query = before.slice(from + 1);
  return /\s/u.test(query) ? null : { from, to: start, query };
}

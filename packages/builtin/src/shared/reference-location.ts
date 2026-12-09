/**
 * Shared helpers for single-segment prefixed resource reference locations (e.g. `items/<id>`, `tasks/<id>`, `messages/<id>`, `turns/<id>`).
 */
export function definePrefixedLocation(prefix: string, validate?: (id: string) => boolean) {
  const head = `${prefix}/`;
  const format = (id: string) => `${head}${id}`;
  const normalize = (raw: string) => {
    const trimmed = raw.trim();
    return trimmed.startsWith(head) ? trimmed.slice(head.length) : trimmed;
  };
  const parse = (location: string): string | null => {
    const trimmed = location.trim();
    if (!trimmed) return null;
    const id = trimmed.startsWith(head) ? trimmed.slice(head.length) : trimmed;
    if (!id || id.includes("/")) return null;
    return validate && !validate(id) ? null : id;
  };
  return { format, normalize, parse };
}

/** Collapse whitespace and truncate without splitting a UTF-16 surrogate pair. */
export function sliceSnippet(text: string, maxChars = 36): string {
  const normalized = text.replace(/\s+/gu, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  let end = maxChars;
  if (end > 0 && end < normalized.length) {
    const prev = normalized.charCodeAt(end - 1);
    const next = normalized.charCodeAt(end);
    if (prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      end -= 1;
    }
  }
  return `${normalized.slice(0, end)}…`;
}

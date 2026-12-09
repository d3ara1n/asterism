import type { Json } from "@asterism-app/sdk/contracts";

export type PathSegment = string | number;

const identifierPattern = /^[A-Za-z_$][A-Za-z0-9_$]*$/u;

export function formatJsonPath(segments: readonly PathSegment[]): string {
  if (segments.length === 0) return "$";
  let result = "";
  for (const segment of segments) {
    if (typeof segment === "number") {
      result += `[${segment}]`;
    } else if (identifierPattern.test(segment)) {
      result += result ? `.${segment}` : segment;
    } else {
      result += `[${JSON.stringify(segment)}]`;
    }
  }
  return result;
}

export interface SearchMatcher {
  find(text: string): { index: number; length: number } | null;
}

export function createSearchMatcher(query: string, options?: { readonly caseSensitive?: boolean; readonly regex?: boolean }): SearchMatcher {
  if (!query) throw new RangeError("Search query must not be empty.");
  const caseSensitive = options?.caseSensitive ?? false;
  if (options?.regex) {
    let compiled: RegExp;
    try { compiled = new RegExp(query, caseSensitive ? "u" : "iu"); }
    catch (error) { throw new RangeError(`Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`); }
    return {
      find(text) {
        const match = compiled.exec(text);
        if (!match) return null;
        return { index: match.index, length: match[0].length };
      },
    };
  }
  const needle = caseSensitive ? query : query.toLowerCase();
  return {
    find(text) {
      const haystack = caseSensitive ? text : text.toLowerCase();
      const index = haystack.indexOf(needle);
      return index < 0 ? null : { index, length: needle.length };
    },
  };
}

export interface JsonTextMatch {
  readonly jsonPath: string;
  readonly snippet: string;
}

export function searchRecordData(
  data: Json,
  matcher: SearchMatcher,
  options?: { readonly maxMatchesPerRecord?: number; readonly snippetRadius?: number },
): JsonTextMatch[] {
  const maxMatches = options?.maxMatchesPerRecord ?? 3;
  const radius = options?.snippetRadius ?? 80;
  const matches: JsonTextMatch[] = [];

  const visit = (value: Json, segments: PathSegment[]) => {
    if (matches.length >= maxMatches) return;
    if (typeof value === "string") {
      const hit = matcher.find(value);
      if (hit) {
        matches.push({
          jsonPath: formatJsonPath(segments),
          snippet: buildSnippet(value, hit.index, hit.length, radius),
        });
      }
      return;
    }
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length && matches.length < maxMatches; index++) {
        visit(value[index]!, [...segments, index]);
      }
      return;
    }
    for (const [key, entry] of Object.entries(value)) {
      if (matches.length >= maxMatches) break;
      visit(entry, [...segments, key]);
    }
  };

  visit(data, []);
  return matches;
}

export function buildSnippet(text: string, matchStart: number, matchLength: number, radius = 80): string {
  const start = adjustSurrogateStart(text, Math.max(0, matchStart - radius));
  const end = adjustSurrogateEnd(text, Math.min(text.length, matchStart + Math.max(1, matchLength) + radius));
  const collapsed = text.slice(start, end).replace(/\s+/gu, " ").trim();
  return `${start > 0 ? "…" : ""}${collapsed}${end < text.length ? "…" : ""}`;
}

function adjustSurrogateStart(text: string, index: number): number {
  if (index > 0 && index < text.length && isLowSurrogate(text.charCodeAt(index)) && isHighSurrogate(text.charCodeAt(index - 1))) {
    return index - 1;
  }
  return index;
}

function adjustSurrogateEnd(text: string, index: number): number {
  if (index > 0 && index < text.length && isHighSurrogate(text.charCodeAt(index - 1)) && isLowSurrogate(text.charCodeAt(index))) {
    return index + 1;
  }
  return index;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

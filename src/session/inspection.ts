import type { Json } from "@asterism-app/sdk/contracts";
import type { TruncatedFieldInfo } from "@asterism-app/sdk/runtime";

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

/** Parse a path produced by formatJsonPath (optional leading "$"). Throws RangeError on invalid syntax. */
export function parseJsonPath(path: string): PathSegment[] {
  const input = path.trim();
  if (!input || input === "$") return [];
  const segments: PathSegment[] = [];
  let index = input.startsWith("$") ? 1 : 0;
  while (index < input.length) {
    const ch = input[index]!;
    if (ch === ".") {
      index++;
      const start = index;
      while (index < input.length && input[index] !== "." && input[index] !== "[") index++;
      if (index === start) throw new RangeError(`Invalid JSON path: ${path}`);
      segments.push(input.slice(start, index));
    } else if (ch === "[") {
      index++;
      if (index >= input.length) throw new RangeError(`Invalid JSON path: ${path}`);
      if (input[index] === "\"") {
        const start = index;
        index++;
        let escaped = false;
        while (index < input.length) {
          const current = input[index]!;
          index++;
          if (escaped) escaped = false;
          else if (current === "\\") escaped = true;
          else if (current === "\"") break;
        }
        if (input[index] !== "]") throw new RangeError(`Invalid JSON path: ${path}`);
        let key: unknown;
        try { key = JSON.parse(input.slice(start, index)); }
        catch { throw new RangeError(`Invalid JSON path: ${path}`); }
        if (typeof key !== "string") throw new RangeError(`Invalid JSON path: ${path}`);
        segments.push(key);
        index++;
      } else {
        const start = index;
        while (index < input.length && input[index] !== "]") index++;
        if (index >= input.length) throw new RangeError(`Invalid JSON path: ${path}`);
        const raw = input.slice(start, index);
        if (!/^\d+$/u.test(raw)) throw new RangeError(`Invalid JSON path: ${path}`);
        segments.push(Number(raw));
        index++;
      }
    } else {
      if (segments.length > 0) throw new RangeError(`Invalid JSON path: ${path}`);
      const start = index;
      while (index < input.length && input[index] !== "." && input[index] !== "[") index++;
      segments.push(input.slice(start, index));
    }
  }
  return segments;
}

export function getAtJsonPath(root: Json, path: string): { found: true; value: Json } | { found: false } {
  const segments = parseJsonPath(path);
  let current: Json = root;
  for (const segment of segments) {
    if (typeof segment === "number") {
      if (!Array.isArray(current) || segment < 0 || segment >= current.length) return { found: false };
      current = current[segment]!;
    } else {
      if (current === null || typeof current !== "object" || Array.isArray(current) || !Object.hasOwn(current, segment)) return { found: false };
      current = current[segment]!;
    }
  }
  return { found: true, value: current };
}

export const DEFAULT_MAX_STRING_LENGTH = 2_000;
export const DEFAULT_MAX_TOTAL_CHARS = 16_000;
export const DEFAULT_FIELD_SLICE_LIMIT = 4_000;
export const MAX_FIELD_SLICE_LIMIT = 32_000;

export function truncateRecordData(
  data: Json,
  options?: { readonly maxStringLength?: number; readonly maxTotalChars?: number },
): { data: Json; truncatedPaths: TruncatedFieldInfo[] } {
  const maxStringLength = Math.max(32, Math.min(options?.maxStringLength ?? DEFAULT_MAX_STRING_LENGTH, MAX_FIELD_SLICE_LIMIT));
  const maxTotalChars = Math.max(maxStringLength, Math.min(options?.maxTotalChars ?? DEFAULT_MAX_TOTAL_CHARS, 128_000));
  const truncatedPaths: TruncatedFieldInfo[] = [];
  let remaining = maxTotalChars;

  const visit = (value: Json, segments: PathSegment[]): Json => {
    if (typeof value === "string") {
      const budget = Math.min(maxStringLength, Math.max(0, remaining));
      if (value.length <= budget) {
        remaining -= value.length;
        return value;
      }
      const shown = sliceUnicodeSafe(value, 0, budget).length;
      remaining = Math.max(0, remaining - shown);
      truncatedPaths.push({ path: formatJsonPath(segments), length: value.length, shown });
      const prefix = value.slice(0, shown);
      return `${prefix}… [truncated ${value.length - shown} of ${value.length} chars]`;
    }
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) {
      return value.map((item, index) => visit(item, [...segments, index]));
    }
    const copy: Record<string, Json> = {};
    for (const [key, entry] of Object.entries(value)) {
      copy[key] = visit(entry, [...segments, key]);
    }
    return copy;
  };

  return { data: visit(data, []), truncatedPaths };
}

export function sliceRecordField(
  data: Json,
  path: string,
  options?: { readonly offset?: number; readonly limit?: number },
): { totalLength: number; offset: number; text: string; hasMore: boolean; nextOffset: number | null } {
  const resolved = getAtJsonPath(data, path);
  if (!resolved.found) throw new Error(`Field path not found: ${path}`);
  const full = typeof resolved.value === "string" ? resolved.value : JSON.stringify(resolved.value, null, 2);
  const offset = Math.max(0, Math.min(options?.offset ?? 0, full.length));
  const limit = Math.max(1, Math.min(options?.limit ?? DEFAULT_FIELD_SLICE_LIMIT, MAX_FIELD_SLICE_LIMIT));
  const text = sliceUnicodeSafe(full, offset, limit);
  const next = offset + text.length;
  const hasMore = next < full.length;
  return { totalLength: full.length, offset, text, hasMore, nextOffset: hasMore ? next : null };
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

function sliceUnicodeSafe(text: string, start: number, maxLength: number): string {
  if (maxLength <= 0 || start >= text.length) return "";
  let end = Math.min(text.length, start + maxLength);
  if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1)) && isLowSurrogate(text.charCodeAt(end))) {
    end = Math.max(start, end - 1);
  }
  return text.slice(start, end);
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

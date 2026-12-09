import type { Json } from "@asterism-app/sdk/contracts";

export type PathSegment = string | number;

export interface TruncatedFieldInfo {
  readonly path: string;
  readonly length: number;
  readonly shown: number;
}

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

function normalizeBoundedInt(value: number | undefined, fallback: number, min: number, max: number, label: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < min) throw new RangeError(`${label} must be at least ${min}.`);
  return Math.max(min, Math.min(Math.floor(value), max));
}

function truncateValue(
  root: Json,
  budget: { remaining: number; maxStringLength: number },
): { data: Json; truncatedPaths: TruncatedFieldInfo[] } {
  const truncatedPaths: TruncatedFieldInfo[] = [];

  const visit = (value: Json, segments: PathSegment[]): Json => {
    if (typeof value === "string") {
      const allowed = Math.min(budget.maxStringLength, Math.max(0, budget.remaining));
      if (value.length <= allowed) {
        budget.remaining -= value.length;
        return value;
      }
      const shown = sliceUnicodeSafe(value, 0, allowed).length;
      const marker = `${value.slice(0, shown)}… [truncated ${value.length - shown} of ${value.length} chars]`;
      // Do not inflate short values with a truncation marker longer than the original string.
      if (marker.length >= value.length) {
        budget.remaining = Math.max(0, budget.remaining - value.length);
        return value;
      }
      budget.remaining = Math.max(0, budget.remaining - shown);
      truncatedPaths.push({ path: formatJsonPath(segments), length: value.length, shown });
      return marker;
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

  return { data: visit(root, []), truncatedPaths };
}

export function truncateRecords(
  records: readonly Json[],
  options?: { readonly maxStringLength?: number; readonly maxTotalChars?: number },
): { data: Json; truncatedPaths: TruncatedFieldInfo[] }[] {
  const maxStringLength = normalizeBoundedInt(options?.maxStringLength, DEFAULT_MAX_STRING_LENGTH, 32, MAX_FIELD_SLICE_LIMIT, "maxStringLength");
  const maxTotalChars = normalizeBoundedInt(options?.maxTotalChars, DEFAULT_MAX_TOTAL_CHARS, 256, 128_000, "maxTotalChars");
  const budget = { remaining: maxTotalChars, maxStringLength };
  return records.map(record => truncateValue(record, budget));
}

export function truncateRecordData(
  data: Json,
  options?: { readonly maxStringLength?: number; readonly maxTotalChars?: number },
): { data: Json; truncatedPaths: TruncatedFieldInfo[] } {
  return truncateRecords([data], options)[0]!;
}

export function sliceRecordField(
  data: Json,
  path: string,
  options?: { readonly offset?: number; readonly limit?: number },
): { totalLength: number; offset: number; text: string; hasMore: boolean; nextOffset: number | null } {
  const resolved = getAtJsonPath(data, path);
  if (!resolved.found) throw new Error(`Field path not found: ${path}`);
  const full = typeof resolved.value === "string" ? resolved.value : JSON.stringify(resolved.value, null, 2);
  if (options?.offset !== undefined && (!Number.isFinite(options.offset) || options.offset < 0)) {
    throw new RangeError("offset must be a non-negative number.");
  }
  const offset = Math.max(0, Math.min(Math.floor(options?.offset ?? 0), full.length));
  const limit = normalizeBoundedInt(options?.limit, DEFAULT_FIELD_SLICE_LIMIT, 1, MAX_FIELD_SLICE_LIMIT, "limit");
  const text = sliceUnicodeSafe(full, offset, limit, true);
  const next = offset + text.length;
  const hasMore = next < full.length;
  return { totalLength: full.length, offset, text, hasMore, nextOffset: hasMore ? next : null };
}

function sliceUnicodeSafe(text: string, start: number, maxLength: number, advancePastSurrogate = false): string {
  if (maxLength <= 0 || start >= text.length) return "";
  let end = Math.min(text.length, start + maxLength);
  if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1)) && isLowSurrogate(text.charCodeAt(end))) {
    if (end - 1 > start || !advancePastSurrogate) {
      end = Math.max(start, end - 1);
    } else {
      // Advance by one full code point when limit=1 starts on a surrogate pair so paging never stalls.
      end = Math.min(text.length, end + 1);
    }
  }
  return text.slice(start, end);
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

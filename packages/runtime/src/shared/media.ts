export const mediaScheme = "asterism-media";
export const desktopMediaPrefix = `${mediaScheme}://preview/`;
export const webMediaPrefix = "/_asterism/media/";
export const webDownloadPrefix = "/_asterism/download/";

export interface MediaRequest {
  method: string;
  range?: string;
  signal?: AbortSignal;
  download?: true;
}

/** A browser GET owns the entire transfer, including cancellation of the provider. */
export interface DownloadSource {
  readonly filename: string;
  readonly size?: number;
  readonly signal: AbortSignal;
  open(): AsyncIterable<Uint8Array>;
  close(): Promise<void>;
}

interface ByteSpan { offset: number; length: number }

/** The lifetime of the captured source is independent of any one response. */
export interface MediaSource {
  readonly size: number;
  readonly mediaType: string;
  readonly signal: AbortSignal;
  open(range: ByteSpan): AsyncIterable<Uint8Array>;
}

interface MediaResponsePlan {
  status: number;
  headers: Record<string, string>;
  /** Absent for responses without a body, including HEAD. */
  range?: ByteSpan;
}

/** Support a single byte range. Ignore malformed, unknown and multipart ranges
 * (full GET); a valid range selecting no bytes is unsatisfiable. */
function selectBytes(size: number, value: string): ByteSpan | "unsatisfiable" | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || (!match[1] && !match[2])) return;
  if (!match[1]) {
    const length = Math.min(size, Number(match[2]));
    return length ? { offset: size - length, length } : "unsatisfiable";
  }
  const offset = Number(match[1]);
  const last = match[2] ? Number(match[2]) : Infinity;
  if (last < offset) return;
  if (offset >= size) return "unsatisfiable";
  return { offset, length: Math.min(last, size - 1) - offset + 1 };
}

/** The stored representation is unencoded; HTTP endpoints are inclusive. */
export function planMediaResponse(size: number, mediaType: string, method: string, range?: string): MediaResponsePlan {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  if (method !== "GET" && method !== "HEAD") {
    return { status: 405, headers: { ...headers, Allow: "GET, HEAD" } };
  }
  headers["Accept-Ranges"] = "bytes";
  const span = method === "GET" && range ? selectBytes(size, range) : undefined;
  if (span === "unsatisfiable") {
    return { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } };
  }
  headers["Content-Type"] = mediaType;
  headers["Content-Length"] = String(span?.length ?? size);
  if (span) {
    headers["Content-Range"] = `bytes ${span.offset}-${span.offset + span.length - 1}/${size}`;
    return { status: 206, headers, range: span };
  }
  if (method === "HEAD" || !size) return { status: 200, headers };
  return { status: 200, headers, range: { offset: 0, length: size } };
}

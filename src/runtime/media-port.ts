import type { MessagePortMain } from "electron";
import { toUSVString } from "node:util";
import { contentChunkSize } from "@asterism-app/runtime/shared/content.ts";
import { planMediaResponse, type DownloadSource, type MediaRequest, type MediaSource } from "@asterism-app/runtime/shared/media.ts";
import type { MediaReply } from "../shared/media-port.ts";

function finish(port: MessagePortMain, status: number, headers: Record<string, string> = { "Cache-Control": "no-store" }) {
  port.postMessage({ kind: "head", status, headers, body: false } satisfies MediaReply);
  port.close();
}

export function serveMedia(port: MessagePortMain, source: MediaSource | undefined, request: MediaRequest): void {
  if (!source || source.signal.aborted) return finish(port, 404);
  const { status, headers, range } = planMediaResponse(source.size, source.mediaType, request.method, request.range);
  if (!range) return finish(port, status, headers);
  stream(port, source.signal, source.open(range), { status, headers });
}

/** RFC 6266: use a leaf name, an ASCII fallback and the UTF-8 name for modern clients. */
function disposition(filename: string): string {
  const leaf = (filename.split(/[\\/]/).at(-1) ?? "").replace(/[\x00-\x1f\x7f]/g, "").trim();
  const name = !leaf || leaf === "." || leaf === ".." ? "file" : toUSVString(leaf);
  const ascii = name.replace(/[^ -~]|["%]/g, "_");
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

/** Providers choose their own chunk size. A small view of a large buffer must not
 * transfer the entire backing buffer over the utility port. */
async function* downloadChunks(source: DownloadSource) {
  for await (const bytes of source.open()) {
    for (let start = 0; start < bytes.length; start += contentChunkSize) {
      const chunk = bytes.subarray(start, start + contentChunkSize);
      yield chunk.byteLength === chunk.buffer.byteLength ? chunk : Uint8Array.from(chunk);
    }
  }
}

export function serveDownload(port: MessagePortMain, source: DownloadSource | undefined): void {
  if (!source || source.signal.aborted) return finish(port, 404);
  const headers: Record<string, string> = {
    "Content-Disposition": disposition(source.filename),
    "Content-Type": "application/octet-stream",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  if (source.size !== undefined) headers["Content-Length"] = String(source.size);
  stream(port, source.signal, downloadChunks(source), { status: 200, headers }, () => source.close());
}

/** Media opens lazily; a one-use download probes its first chunk before committing
 * attachment headers so a provider failure cannot look like an empty file. */
function stream(port: MessagePortMain, signal: AbortSignal, bytes: AsyncIterable<Uint8Array>,
  head: { status: number; headers: Record<string, string> }, release?: () => Promise<void>) {
  const send = (message: MediaReply) => port.postMessage(message);
  const reader = bytes[Symbol.asyncIterator]();
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    port.removeAllListeners();
    port.close();
    // Abort an in-flight provider read before waiting for its iterator to unwind.
    void Promise.all([release?.(), reader.return?.()]).catch(error => console.error("File response cleanup failed.", error));
  };
  let first: IteratorResult<Uint8Array> | undefined;
  const pull = async () => {
    try {
      const chunk = first ?? await reader.next();
      first = undefined;
      if (closed) return;
      if (chunk.done) {
        send({ kind: "end" });
        close();
      } else {
        send({ kind: "chunk", bytes: chunk.value });
        port.once("message", pull);
      }
    } catch (error) {
      if (closed) return;
      console.error("File response read failed.", error);
      close();
    }
  };
  signal.addEventListener("abort", close);
  port.once("close", close);
  port.start();
  const begin = () => {
    send({ kind: "head", ...head, body: true });
    port.once("message", pull);
  };
  if (!release) { begin(); return; }
  void reader.next().then(chunk => {
    if (closed) return;
    if (chunk.done) {
      send({ kind: "head", ...head, body: false });
      close();
      return;
    }
    first = chunk;
    begin();
  }, error => {
    if (closed) return;
    console.error("Reading the first download chunk failed.", error instanceof Error ? error.message : "Unknown provider error.");
    send({ kind: "head", status: 404, headers: { "Cache-Control": "no-store" }, body: false });
    close();
  });
}

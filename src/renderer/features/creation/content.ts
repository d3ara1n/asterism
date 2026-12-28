import { runtime } from "../../runtime";
import type { ContentRange, ContentRef, FileRef } from "@asterism-app/sdk/contracts";
import type { ContentReader, PreviewSource, RendererContentInput, RendererReceipt } from "@asterism-app/sdk/renderer";
import { clientUuid } from "@asterism-app/runtime/shared/client-uuid";
import { contentChunkSize, sameContentTarget, type ContentCommand, type ContentReply } from "@asterism-app/runtime/shared/content";

type Target = Extract<ContentCommand, { type: "input.open" }>["target"];
type Source = Extract<ContentCommand, { type: "read.open" }>["source"];
type ResolveSource = () => Source | Promise<Source>;
// Inputs compose a reader by spreading it. The open operation retains its identity.
const sources = new WeakMap<ContentReader["open"], ResolveSource>();
const inputs = new WeakMap<RendererContentInput, { target: Target; scope(): Promise<string | undefined> }>();
function resolveSource(reader: ContentReader) {
  const source = sources.get(reader.open);
  if (!source) throw new Error("A host content reader is required.");
  return source();
}
async function execute<K extends ContentReply["kind"]>(command: ContentCommand, kind: K): Promise<Extract<ContentReply, { kind: K }>> {
  const result = await runtime.content.execute(command);
  if (!result.ok) throw Object.assign(new Error(result.error.message), { code: result.error.code });
  if (result.reply.kind === "preview.error") throw Object.assign(new Error("Preview unavailable."), { code: result.reply.code });
  if (result.reply.kind !== kind) throw new Error("Unexpected content response.");
  return result.reply as Extract<ContentReply, { kind: K }>;
}

/** One transport reader per operation. Abort interrupts a pending pull; early iterator return closes it too. */
async function* readChunks(readerId: string, request: typeof execute, signal?: AbortSignal): AsyncIterable<Uint8Array> {
  let closing: Promise<unknown> | undefined;
  const close = () => closing ??= request({ type: "read.close", readerId }, "done").catch(() => {});
  signal?.addEventListener("abort", close, { once: true });
  try {
    for (;;) {
      signal?.throwIfAborted();
      const part = await request({ type: "read.next", readerId }, "bytes");
      signal?.throwIfAborted();
      if (part.done) return;
      yield part.data;
    }
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener("abort", close);
    await close();
  }
}

export function contentReader(source: ResolveSource, request = execute): ContentReader {
  const open = async function* (ref: ContentRef, range?: ContentRange): AsyncIterable<Uint8Array> {
    const { readerId } = await request({ type: "read.open", source: await source(), ref, range }, "reader");
    yield* readChunks(readerId, request);
  };
  sources.set(open, source);
  return { open, async read(ref, range) {
    const parts: Uint8Array[] = []; let size = 0;
    for await (const part of open(ref, range)) {
      size += part.length;
      parts.push(part);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    return bytes;
  } };
}

async function fileInput(source: PreviewSource) {
  return "file" in source ? source : { source: await resolveSource(source.content), ref: source.ref };
}

export async function requestDownload(filename: string, source: PreviewSource, signal?: AbortSignal) {
  const input = await fileInput(source);
  signal?.throwIfAborted();
  return execute({ type: "download.open", filename, input }, "download");
}

/** A viewer keeps its hold until abort. A thumbnail or a page owns only a single request. */
async function previewRequest<K extends "raster" | "preview">(command: ContentCommand, kind: K, signal: AbortSignal,
  cancel: ContentCommand): Promise<Extract<ContentReply, { kind: K }>> {
  signal.throwIfAborted();
  const release = () => { void execute(cancel, "done").catch(() => {}); };
  signal.addEventListener("abort", release, { once: true });
  try {
    const result = await execute(command, kind);
    signal.throwIfAborted();
    if (kind === "raster") signal.removeEventListener("abort", release);
    return result;
  } catch (error) {
    signal.removeEventListener("abort", release);
    signal.throwIfAborted();
    throw error;
  }
}

export async function capturePreview(source: PreviewSource, mediaType: string, signal: AbortSignal) {
  const id = clientUuid();
  return previewRequest({ type: "preview.open", id, input: await fileInput(source), mediaType },
    "preview", signal, { type: "preview.close", id });
}

function bitmap(reply: Extract<ContentReply, { kind: "raster" }>) {
  return new Blob([reply.bytes], { type: reply.mediaType });
}

export async function thumbnail(content: ContentReader, ref: ContentRef, signal: AbortSignal) {
  return previewThumbnail({ content, ref }, signal);
}

export async function previewThumbnail(source: PreviewSource, signal: AbortSignal) {
  const id = clientUuid();
  return bitmap(await previewRequest({ type: "preview.thumbnail", id, input: await fileInput(source) },
    "raster", signal, { type: "preview.close", id }));
}

export async function openPdf(source: PreviewSource, signal: AbortSignal) {
  const { id } = await capturePreview(source, "application/pdf", signal);
  return {
    async page(page: number, request: AbortSignal) {
      signal.throwIfAborted();
      const requestId = clientUuid();
      const result = await previewRequest({ type: "preview.page", id, page, requestId }, "raster", request,
        { type: "preview.cancel", requestId });
      return { image: bitmap(result), pages: result.pages };
    },
  };
}

export async function* openReferencedFile(ref: FileRef, signal?: AbortSignal): AsyncIterable<Uint8Array> {
  signal?.throwIfAborted();
  const { readerId } = await execute({ type: "file.open", ref }, "reader");
  yield* readChunks(readerId, execute, signal);
}

/** Open drafts lazily; plain text creation performs no content IPC. */
export function contentInput(target: Target): RendererContentInput {
  const bound = { ...target };
  let scope: Promise<string> | undefined, closed = false;
  const checkOpen = () => { if (closed) throw new DOMException("The content input is closed.", "AbortError"); };
  const request: typeof execute = (command, kind) => execute(command, kind).catch(error => {
    checkOpen(); throw error;
  });
  const get = () => {
    checkOpen();
    return scope ??= request({ type: "input.open", target: bound }, "input").then(reply => reply.scopeId);
  };
  const content: RendererContentInput = {
    ...contentReader(async () => ({ scopeId: await get() }), request),
    async stage(source, options = {}) {
      options.signal?.throwIfAborted();
      const scopeId = await get();
      checkOpen();
      const { uploadId } = await request({ type: "upload.begin", scopeId }, "upload");
      const total = source instanceof Uint8Array ? source.byteLength : source.size;
      try {
        for (let offset = 0; offset < total; offset += contentChunkSize) {
          options.signal?.throwIfAborted();
          checkOpen();
          const data = source instanceof Uint8Array ? source.slice(offset, offset + contentChunkSize)
            : new Uint8Array(await source.slice(offset, offset + contentChunkSize).arrayBuffer());
          await request({ type: "upload.write", scopeId, uploadId, offset, data }, "done");
          options.progress?.(Math.min(offset + data.length, total), total);
        }
        options.signal?.throwIfAborted();
        return (await request({ type: "upload.seal", scopeId, uploadId }, "content")).ref;
      } catch (error) {
        await execute({ type: "upload.abort", scopeId, uploadId }, "done").catch(() => {}); throw error;
      }
    },
    async retain(refs, reader) {
      if (!refs.length) return;
      const source = await resolveSource(reader);
      const scopeId = await get();
      checkOpen();
      await request({ type: "input.retain", scopeId, source, refs: [...refs] }, "done");
    },
    async release(ref) {
      checkOpen();
      if (scope) await request({ type: "input.release", scopeId: await scope, ref }, "done");
    },
    async close() {
      if (closed) return; closed = true;
      if (scope) { const scopeId = await scope.catch(() => undefined); if (scopeId) await execute({ type: "input.close", scopeId }, "done").catch(() => {}); }
    },
  };
  inputs.set(content, { target: bound, scope: async () => { checkOpen(); return scope; } });
  return content;
}
export async function contentScopeId(content: RendererContentInput | undefined, target: Target): Promise<string | undefined> {
  if (!content) return undefined;
  const input = inputs.get(content);
  if (!input || !sameContentTarget(input.target, target))
    throw new Error("The content input belongs to another command.");
  return input.scope();
}
export async function contentCommand(content: RendererContentInput | undefined, target: Target,
  run: (scopeId: string | undefined) => Promise<RendererReceipt>): Promise<RendererReceipt> {
  try {
    const receipt = await run(await contentScopeId(content, target));
    // Success consumes the draft; failure retains it so the same upload can be retried.
    if (receipt.ok) await content?.close();
    return receipt;
  } catch (error) { return { ok: false, error: { code: "unavailable", message: error instanceof Error ? error.message : "Content input is unavailable." } }; }
}

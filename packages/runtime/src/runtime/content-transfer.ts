import { randomUUID } from "node:crypto";
import { PluginApiError } from "@asterism-app/sdk/runtime";
import { contentCommandSchema, contentChunkSize, type ContentCommand, type ContentReply } from "../shared/content.ts";
import type { DownloadSource, MediaSource } from "../shared/media.ts";
import type { RasterRenderer } from "../shared/raster.ts";
import type { SessionService } from "./sessions.ts";
import type { ContentLease, ContentAccess } from "./content-store.ts";

interface Reader { iterator: AsyncIterator<Uint8Array>; first?: IteratorResult<Uint8Array>; tail: Promise<unknown>; controller: AbortController }
interface Preview { scope: ContentLease; source?: MediaSource; pdfPath?: string }
const imageLimit = 32 * 1024 * 1024, pdfLimit = 64 * 1024 * 1024;
class PreviewTooLarge extends Error {}
async function* boundedFile(source: AsyncIterable<Uint8Array>, limit: number) {
  let size = 0;
  for await (const chunk of source) {
    size += chunk.byteLength;
    if (size > limit) throw new PreviewTooLarge();
    yield chunk;
  }
}

/** Each renderer connection owns its drafts, readers, previews and downloads. Backend submissions hold content independently. */
export class ContentTransferService {
  private readonly inputs = new Map<string, ContentLease>();
  private readonly readers = new Map<string, Reader>();
  private readonly previews = new Map<string, Preview>();
  private readonly pages = new Map<string, AbortController>();
  private readonly downloads = new Map<string, { source: DownloadSource; expiry?: NodeJS.Timeout }>();
  private closed = false;
  constructor(private readonly sessions: SessionService, private readonly connectionId?: string, private readonly render?: RasterRenderer) {}
  mediaSource(id: string): MediaSource | undefined { return this.previews.get(id)?.source; }
  /** Only an unclaimed download expires. Keep it registered during the GET so disconnect still aborts the stream. */
  takeDownload(id: string): DownloadSource | undefined {
    const download = this.downloads.get(id);
    if (!download?.expiry) return;
    clearTimeout(download.expiry);
    delete download.expiry;
    return download.source;
  }
  private scope(id: string): ContentLease {
    const scope = this.inputs.get(id);
    if (!scope) throw new PluginApiError("unavailable", "The content input is unavailable.");
    scope.check(); return scope;
  }
  private access(source: Extract<ContentCommand, { type: "read.open" }>["source"]): ContentAccess {
    if ("scopeId" in source) return { scope: this.scope(source.scopeId) };
    const path = this.sessions.tree.view(source.sessionId).timelineIds();
    if (!this.sessions.tree.workbench(source.sessionId).objects.some(object => object.id === source.objectId))
      throw new PluginApiError("foreign_resource", "The content object is not on the current session path.");
    return { sessionId: source.sessionId, objectId: source.objectId, recordIds: new Set(path) };
  }
  private openDownload({ input, filename }: Extract<ContentCommand, { type: "download.open" }>): ContentReply {
    if (!this.connectionId?.startsWith("web:")) throw new PluginApiError("unavailable", "Downloads require a Web connection.");
    const id = randomUUID(), sessions = this.sessions, store = sessions.content;
    const scope = store.scope(), signal = scope.controller.signal;
    try {
      const size = "file" in input ? undefined : store.holdFile(scope, input.ref, this.access(input.source)).size;
      async function* body() {
        scope.check();
        if ("file" in input) yield* sessions.openFile(input.file, signal);
        else yield* store.reader({ scope }).open(input.ref);
      }
      const stream = body();
      const source: DownloadSource = {
        filename, size, signal, open: () => stream,
        close: async () => {
          if (!this.downloads.delete(id)) return;
          clearTimeout(expiry);
          await Promise.all([scope.close(), stream.return(undefined)]);
        },
      };
      const expiry = setTimeout(() => {
        void source.close().catch(error => console.error("Expired download cleanup failed.", error));
      }, 60_000).unref();
      this.downloads.set(id, { source, expiry });
      return { kind: "download", id, connectionId: this.connectionId };
    } catch (error) { void scope.close(); throw error; }
  }
  private async openPreview(command: Extract<ContentCommand, { type: "preview.open" | "preview.thumbnail" }>): Promise<ContentReply> {
    if (!this.connectionId) throw new PluginApiError("unavailable", "Preview requires a renderer connection.");
    const { id, input } = command;
    if (this.previews.has(id)) throw new PluginApiError("invalid_argument", "The preview ID is already in use.");
    const thumbnail = command.type === "preview.thumbnail";
    const image = thumbnail || command.mediaType.startsWith("image/");
    const pdf = !thumbnail && command.mediaType === "application/pdf";
    if ("file" in input && !image && !pdf)
      throw new PluginApiError("invalid_argument", "File reference previews require images or PDFs.");

    const store = this.sessions.content, scope = store.scope(), signal = scope.controller.signal;
    const preview: Preview = { scope };
    this.previews.set(id, preview);
    try {
      const limit = pdf ? pdfLimit : imageLimit;
      const ref = "file" in input
        ? await store.writer({ scope }).stage(boundedFile(this.sessions.openFile(input.file, signal), limit))
        : input.ref;
      const { path, size } = store.holdFile(scope, ref, "file" in input ? { scope } : this.access(input.source));
      if ((image || pdf) && size > limit) return { kind: "preview.error", code: "preview_too_large" };
      if (thumbnail) {
        if (!this.render) return { kind: "preview.error", code: "unavailable" };
        const result = await scope.track(this.render({ path, kind: "thumbnail" }, signal));
        if (result.kind === "raster") return result;
        return { kind: "preview.error", code: result.kind === "error" ? result.code : "unavailable" };
      }
      let type = command.mediaType;
      if (image) {
        if (!this.render) return { kind: "preview.error", code: "unavailable" };
        const result = await scope.track(this.render({ path, kind: "inspect" }, signal));
        signal.throwIfAborted();
        if (result.kind !== "image") return { kind: "preview.error", code: result.kind === "error" ? result.code : "unavailable" };
        type = result.mediaType;
      }
      if (pdf) preview.pdfPath = path;
      else {
        const reader = store.reader({ scope });
        preview.source = { size, mediaType: type, signal, open: range => reader.open(ref, range) };
      }
      return { kind: "preview", id, size, connectionId: this.connectionId };
    } catch (error) {
      if (error instanceof PreviewTooLarge) return { kind: "preview.error", code: "preview_too_large" };
      if (signal.aborted) return { kind: "preview.error", code: "unavailable" };
      throw error;
    } finally {
      // Only a published URL or PDF keeps the hold after opening.
      if (!preview.source && !preview.pdfPath) {
        if (this.previews.get(id) === preview) this.previews.delete(id);
        await scope.close();
      }
    }
  }
  private async page({ id, page, requestId }: Extract<ContentCommand, { type: "preview.page" }>): Promise<ContentReply> {
    const preview = this.previews.get(id);
    if (!preview?.pdfPath || !this.render) return { kind: "preview.error", code: "unavailable" };
    if (this.pages.has(requestId)) throw new PluginApiError("invalid_argument", "The page request ID is already in use.");
    const controller = new AbortController();
    this.pages.set(requestId, controller);
    const signal = AbortSignal.any([preview.scope.controller.signal, controller.signal]);
    try {
      const result = await preview.scope.track(this.render({ kind: "page", path: preview.pdfPath, page }, signal));
      signal.throwIfAborted();
      if (result.kind === "raster") return result;
      return { kind: "preview.error", code: result.kind === "error" ? result.code : "unavailable" };
    } catch (error) {
      if (signal.aborted) return { kind: "preview.error", code: "unavailable" };
      throw error;
    } finally { this.pages.delete(requestId); }
  }
  async execute(raw: unknown): Promise<ContentReply> {
    if (this.closed) throw new PluginApiError("unavailable", "Content transfer is closed.");
    const parsed = contentCommandSchema.safeParse(raw);
    if (!parsed.success) throw new PluginApiError("invalid_argument", "Invalid content command.");
    const command = parsed.data, store = this.sessions.content;
    switch (command.type) {
      case "input.open": {
        const scope = this.sessions.openContentInput(command.target); this.inputs.set(scope.id, scope);
        return { kind: "input", scopeId: scope.id };
      }
      case "input.close": {
        const scope = this.inputs.get(command.scopeId); this.inputs.delete(command.scopeId);
        await scope?.close(); return { kind: "done" };
      }
      case "input.release": {
        this.scope(command.scopeId).release(command.ref); return { kind: "done" };
      }
      case "input.retain": {
        store.retainRefs(this.scope(command.scopeId), command.refs, this.access(command.source));
        return { kind: "done" };
      }
      case "download.open": return this.openDownload(command);
      case "preview.thumbnail": case "preview.open": return this.openPreview(command);
      case "preview.page": return this.page(command);
      case "preview.cancel":
        this.pages.get(command.requestId)?.abort(); return { kind: "done" };
      case "preview.close": {
        const preview = this.previews.get(command.id); this.previews.delete(command.id);
        await preview?.scope.close(); return { kind: "done" };
      }
      case "upload.begin": {
        const scope = this.scope(command.scopeId);
        const uploadId = await scope.track(store.begin(scope)); return { kind: "upload", uploadId };
      }
      case "upload.write":
        await store.write(this.scope(command.scopeId), command.uploadId, command.offset, command.data); return { kind: "done" };
      case "upload.seal":
        return { kind: "content", ref: await store.seal(this.scope(command.scopeId), command.uploadId) };
      case "upload.abort":
        await store.abort(this.scope(command.scopeId), command.uploadId); return { kind: "done" };
      case "read.open": case "file.open": {
        if (this.readers.size >= 32) throw new PluginApiError("unavailable", "Too many content readers.");
        const controller = new AbortController();
        const source = command.type === "read.open" ? store.reader(this.access(command.source)).open(command.ref, command.range)
          : this.sessions.openFile(command.ref, controller.signal);
        async function* chunks() {
          for await (const chunk of source) for (let offset = 0; offset < chunk.length; offset += contentChunkSize)
            yield chunk.subarray(offset, offset + contentChunkSize);
        }
        const iterator = chunks()[Symbol.asyncIterator]();
        const reader: Reader = { iterator, tail: Promise.resolve(), controller }, readerId = randomUUID();
        this.readers.set(readerId, reader);
        // Publish the handle before a provider can block so read.close can abort its first pull.
        // Stored reads still establish access and pin the content during read.open.
        if (command.type === "file.open") return { kind: "reader", readerId };
        const first = iterator.next(); reader.tail = first;
        try { reader.first = await first; return { kind: "reader", readerId }; }
        catch (error) { this.readers.delete(readerId); await iterator.return?.(); throw error; }
      }
      case "read.next": {
        const reader = this.readers.get(command.readerId);
        if (!reader) throw new PluginApiError("unavailable", "The content reader is closed.");
        const work = reader.tail.then(async () => {
          const next = reader.first ?? await reader.iterator.next(); reader.first = undefined;
          if (next.done) this.readers.delete(command.readerId);
          return { kind: "bytes" as const, data: next.value ?? new Uint8Array(), done: next.done === true };
        });
        reader.tail = work;
        try { return await work; }
        catch (error) {
          if (reader.controller.signal.aborted) throw new PluginApiError("unavailable", "The content reader is closed.");
          this.readers.delete(command.readerId);
          await reader.iterator.return?.();
          throw error;
        }
      }
      case "read.close": await this.closeReader(command.readerId); return { kind: "done" };
      case "reset": await this.reset(); return { kind: "done" };
    }
  }
  private async closeReader(id: string): Promise<void> {
    const reader = this.readers.get(id); this.readers.delete(id);
    reader?.controller.abort();
    if (reader) { await reader.tail.catch(() => {}); await reader.iterator.return?.(); }
  }
  private async reset(): Promise<void> {
    const inputs = [...this.inputs.values()]; this.inputs.clear();
    const previews = [...this.previews.values()]; this.previews.clear();
    try {
      await Promise.all([
        ...previews.map(preview => preview.scope.close()),
        ...[...this.downloads.values()].map(download => download.source.close()),
        ...[...this.readers.keys()].map(id => this.closeReader(id)),
      ]);
    } finally { await Promise.all(inputs.map(scope => scope.close())); }
  }
  async close(): Promise<void> { this.closed = true; await this.reset(); }
}

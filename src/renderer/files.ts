import { contentChunkSize } from "@asterism-app/runtime/shared/content";
import { desktopMediaPrefix, webDownloadPrefix, webMediaPrefix } from "@asterism-app/runtime/shared/media";
import { capturePreview, openPdf, openReferencedFile, requestDownload, thumbnail } from "./features/creation/content";
import type { RendererApplicationServices } from "@asterism-app/sdk/renderer";
import { host, isDesktopHost } from "./host";

export const rendererFiles: RendererApplicationServices["files"] = {
  open: openReferencedFile,
  thumbnail,
  pdf: openPdf,
  async deliver(filename, source, signal) {
    signal?.throwIfAborted();
    if (!isDesktopHost) {
      const { connectionId, id } = await requestDownload(filename, source, signal);
      signal?.throwIfAborted();
      const link = document.createElement("a");
      link.href = `${webDownloadPrefix}${connectionId}/${id}`;
      link.download = filename;
      link.click();
      return "requested";
    }
    async function* bytes() {
      signal?.throwIfAborted();
      const stream = "file" in source ? openReferencedFile(source.file, signal) : source.content.open(source.ref);
      for await (const chunk of stream) { signal?.throwIfAborted(); yield chunk; }
      signal?.throwIfAborted();
    }
    return await rendererFiles.save(filename, bytes()) ? "saved" : "cancelled";
  },
  async preview(source, mediaType, signal) {
    if (mediaType === "application/pdf") throw new Error("PDF previews require the page reader.");
    const { id, size, connectionId } = await capturePreview(source, mediaType, signal);
    const url = isDesktopHost ? `${desktopMediaPrefix}${id}` : `${webMediaPrefix}${connectionId}/${id}`;
    return { url, size };
  },
  async save(filename, source) {
    const opened = await host.saveFile({ type: "begin", filename });
    if (opened.kind !== "opened") throw new Error("Unexpected save response.");
    if (!opened.id) return false;
    const id = opened.id;
    try {
      for await (const bytes of source) for (let offset = 0; offset < bytes.length; offset += contentChunkSize)
        await host.saveFile({ type: "write", id, data: Uint8Array.from(bytes.subarray(offset, offset + contentChunkSize)) });
      await host.saveFile({ type: "finish", id });
      return true;
    } catch (error) {
      await host.saveFile({ type: "abort", id }).catch(() => {});
      throw error;
    }
  },
};

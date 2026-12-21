import { contentChunkSize } from "@asterism-app/runtime/shared/content";
import { desktopMediaPrefix, webMediaPrefix } from "@asterism-app/runtime/shared/media";
import { capturePreview, openPdf, openReferencedFile, thumbnail } from "./features/creation/content";
import type { RendererApplicationServices } from "@asterism-app/sdk/renderer";
import { host, isDesktopHost } from "./host";

export const rendererFiles: RendererApplicationServices["files"] = {
  open: openReferencedFile,
  thumbnail,
  pdf: openPdf,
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

import { encodeWebp, imageFilename, MAX_IMAGE_BYTES, optimizableImage } from "../../shared/image.ts";

/** Optimize while the file is pending in the composer, before any bytes cross the upload connection. */
export async function prepareUpload(file: File, mediaType: string, signal: AbortSignal): Promise<File> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(mediaType) || file.size > MAX_IMAGE_BYTES) return file;
  const header = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
  signal.throwIfAborted();
  if (!optimizableImage(header, file.size, mediaType)) return file;
  const image = await createImageBitmap(file);
  try {
    const encoded = await encodeWebp(image.width, image.height, signal, async (width, height, quality) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Image encoding is unavailable.");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 0, 0, width, height);
      const blob = await canvas.convertToBlob({ type: "image/webp", quality: quality / 100 });
      if (blob.type !== "image/webp") throw new Error("WebP encoding is unavailable.");
      return blob;
    });
    return encoded.size < file.size
      ? new File([encoded], imageFilename(file.name, "image/webp"), { type: "image/webp" })
      : file;
  } finally { image.close(); }
}

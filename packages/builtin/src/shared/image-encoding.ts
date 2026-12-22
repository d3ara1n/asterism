import { MAX_IMAGE_BYTES, encodeWebp, optimizableImage } from "./image.ts";

interface Image { bytes: Uint8Array; mediaType: string }

export async function readImageBytes(source: AsyncIterable<Uint8Array>, signal: AbortSignal, tooLarge: () => Error) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of source) {
    signal.throwIfAborted();
    size += chunk.length;
    if (size > MAX_IMAGE_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

/** Screenshots have a fixed WebP output contract. Source files keep their encoding if it is already smaller. */
export async function encodeImage(source: Image, signal: AbortSignal, screen?: "browser" | "terminal"): Promise<Image> {
  const { bytes, mediaType } = source;
  if (!optimizableImage(bytes, bytes.length, mediaType, !!screen)) {
    if (screen) throw new Error("Expected a static PNG screenshot of at most 32 million pixels.");
    return source;
  }
  signal.throwIfAborted();
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  // Native quality 100 selects lossless WebP, particularly effective for terminal glyphs and flat fills.
  const encoded = await encodeWebp(image.naturalWidth, image.naturalHeight, signal, async (width, height, quality) => {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width, height);
    return canvas.encode("webp", quality);
  }, screen === "terminal" ? 100 : 90);
  return !screen && bytes.length <= encoded.length ? source : { bytes: encoded, mediaType: "image/webp" };
}

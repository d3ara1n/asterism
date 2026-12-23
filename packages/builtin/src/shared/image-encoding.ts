import { MAX_IMAGE_BYTES, encodeWebp, optimizableImage } from "./image.ts";
import { MAX_INLINE_FILE_BYTES } from "./model-media.ts";

interface Image { bytes: Uint8Array; mediaType: string }

export class ImageEncodingError extends Error {
  constructor(readonly code: string, message: string, options?: ErrorOptions) { super(message, options); }
}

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

// Serialize native decoding and all its canvases across see tools, not the source reads or content store.
let nativeEncoding = Promise.resolve();

/** Only the selected representation must fit the per-file limit, including originals kept to preserve animation. */
export async function encodeImage(source: Image, signal: AbortSignal, screen?: "browser" | "terminal"): Promise<Image> {
  signal.throwIfAborted();
  const { bytes, mediaType } = source;
  let result = source;
  if (optimizableImage(bytes, bytes.length, mediaType, !!screen)) {
    const job = nativeEncoding.then(() => encodeNative(bytes, signal, screen === "terminal"));
    nativeEncoding = job.then(() => {}, () => {});
    try {
      const encoded = await job;
      if (screen || encoded.length < bytes.length) result = { bytes: encoded, mediaType: "image/webp" };
    } catch (cause) {
      signal.throwIfAborted();
      throw new ImageEncodingError("image_encoding_failed", `Could not encode the image: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    }
  } else if (screen) {
    throw new ImageEncodingError("unsupported_image", "Expected a static PNG screenshot of at most 32 million pixels.");
  }
  if (result.bytes.length > MAX_INLINE_FILE_BYTES) {
    throw new ImageEncodingError("file_too_large", "The resulting image exceeds the 8 MiB per-file limit for see.");
  }
  return result;
}

async function encodeNative(bytes: Uint8Array, signal: AbortSignal, terminal: boolean) {
  signal.throwIfAborted();
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  signal.throwIfAborted();
  const image = await loadImage(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  // Native quality 100 selects lossless WebP, particularly effective for terminal glyphs and flat fills.
  return encodeWebp(image.naturalWidth, image.naturalHeight, signal, async (width, height, quality) => {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width, height);
    return canvas.encode("webp", quality);
  }, terminal ? 100 : 90);
}

import { imageSize } from "image-size";
import { MAX_INLINE_FILE_BYTES } from "./model-media.ts";

/** Identifies images by file headers without trusting extensions; nonimages are not returned as tool files. */
export function imageMediaType(bytes: Uint8Array): string | null {
  const at = (offset: number, ...values: number[]) => values.every((value, i) => bytes[offset + i] === value);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 32_000_000;

export function imageFilename(name: string, mediaType: string): string {
  return mediaType === "image/webp" && !/\.webp$/iu.test(name)
    ? `${name.replace(/\.[^./\\]+$/u, "").slice(0, 250)}.webp` : name;
}

/** acTL precedes the first IDAT in an animated PNG. An incomplete header cannot prove a still image. */
function staticPng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 8 <= bytes.length; offset += 12 + view.getUint32(offset)) {
    const type = view.getUint32(offset + 4);
    if (type === 0x6163544c) return false; // acTL
    if (type === 0x49444154) return true; // IDAT
  }
  return false;
}

/** Preserve animations and avoid decoding unbounded inputs just to optimize an attachment. */
export function optimizableImage(header: Uint8Array, size: number, type: string, screenshot = false) {
  if (!screenshot && size > MAX_IMAGE_BYTES) return false;
  if (imageMediaType(header) !== type) return false;
  if (type === "image/png") {
    if (!staticPng(header)) return false;
  } else if (type === "image/webp") {
    // Re-encode WebP only to admit an oversized still. The VP8X animation flag is bit 1.
    if (size <= MAX_INLINE_FILE_BYTES || header.length < 21 || (header[15] === 0x58 && (header[20]! & 2))) return false;
  } else if (type !== "image/jpeg") return false;
  let dimensions;
  try { dimensions = imageSize(header); }
  catch { return false; }
  const { width, height } = dimensions;
  return width > 0 && height > 0 && width * height <= MAX_IMAGE_PIXELS &&
    (screenshot || Math.max(width, height) <= 16383 || size > MAX_INLINE_FILE_BYTES);
}

/** WebP dimensions are limited to 14 bits. Only reduce resolution further when the full-size encoding cannot fit. */
export async function encodeWebp<T extends Uint8Array | Blob>(width: number, height: number, signal: AbortSignal,
  encode: (width: number, height: number, quality: number) => Promise<T>, quality = 90) {
  let scale = Math.min(1, 16383 / Math.max(width, height));
  for (;;) {
    signal.throwIfAborted();
    const bytes = await encode(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)), quality);
    signal.throwIfAborted();
    const size = bytes instanceof Uint8Array ? bytes.length : bytes.size;
    if (size <= MAX_INLINE_FILE_BYTES) return bytes;
    if (quality > 80) quality = 80;
    else scale *= Math.sqrt(MAX_INLINE_FILE_BYTES / size) * 0.95;
  }
}

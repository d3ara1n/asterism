import { readImageBytes } from "../shared/image-encoding.ts";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { MAX_IMAGE_BYTES, imageMediaType } from "../shared/image.ts";
import { TextError } from "../shared/text.ts";
import { FilesystemError, failed } from "./errors.ts";
import { withinDirectory } from "./paths.ts";

export async function readImageFile(root: string, rel: string, signal: AbortSignal): Promise<{ bytes: Uint8Array; mediaType: string }> {
  signal.throwIfAborted();
  const path = await withinDirectory(root, rel);
  const info = await stat(path);
  if (!info.isFile()) throw new FilesystemError(failed("not_file", "The target requires a regular image file."));
  const tooLarge = () => new TextError("file_too_large", "The image exceeds the 32 MiB source limit for see.");
  if (info.size > MAX_IMAGE_BYTES) throw tooLarge();
  signal.throwIfAborted();
  const bytes = await readImageBytes(createReadStream(path, { end: MAX_IMAGE_BYTES, signal }), signal, tooLarge);
  const mediaType = imageMediaType(bytes);
  if (!mediaType) throw new TextError("unsupported_image", "Supported image formats are PNG, JPEG, GIF, and WebP.");
  return { bytes, mediaType };
}

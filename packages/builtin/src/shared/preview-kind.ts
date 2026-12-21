import { previewsAsImage, type ModelFilePart } from "@asterism-app/sdk/contracts";
import type { AgentInputPart } from "@asterism-app/builtin-api/contracts";

export type InputFile = Exclude<AgentInputPart, { kind: "text" }>;
export type PreviewKind = "image" | "audio" | "video" | "pdf";

/** Inline thumbnails require stored content. A resource address is resolved only on demand. */
export function inlineImage(part: InputFile): part is ModelFilePart & { mediaType: `image/${string}` } {
  return part.kind === "file" && previewsAsImage(part.mediaType);
}

export function previewKind(part: InputFile): PreviewKind | null {
  const type = part.mediaType ?? "";
  if (previewsAsImage(type)) return "image";
  if (type.startsWith("audio/")) return part.kind === "file" ? "audio" : null;
  if (type.startsWith("video/")) return part.kind === "file" ? "video" : null;
  if (type === "application/pdf" || /\.pdf$/iu.test(part.filename ?? "")) return "pdf";
  return null;
}

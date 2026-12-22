import type { ResolvedInputPart } from "../contract.ts";

type FilePart = Extract<ResolvedInputPart, { kind: "file" }>;

function chatFile(part: FilePart, index: number, user: boolean) {
  const base64 = Buffer.from(part.data.buffer, part.data.byteOffset, part.data.byteLength).toString("base64");
  const url = `data:${part.mediaType};base64,${base64}`;
  if (part.mediaType.startsWith("image/")) return { type: "image_url", image_url: { url } };
  if (["audio/wav", "audio/mp3", "audio/mpeg"].includes(part.mediaType))
    return { type: "input_audio", input_audio: { data: base64, format: part.mediaType === "audio/wav" ? "wav" : "mp3" } };
  return { type: "file", file: { filename: part.filename ?? `part-${index}${user && part.mediaType === "application/pdf" ? ".pdf" : ""}`, file_data: url } };
}

export function chatParts(parts: readonly ResolvedInputPart[], user = false) {
  return parts.map((part, index) => part.kind === "text" ? { type: "text", text: part.text } : chatFile(part, index, user));
}

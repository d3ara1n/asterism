import { encodeImage, readImageBytes } from "../shared/image-encoding.ts";
import type { z } from "zod";
import type { FileRef, MessagingMessage, ModelInputPart, ResourceRef } from "@asterism-app/sdk/contracts";
import { MessagingError, type ContentScope, type MessagingHandle } from "@asterism-app/sdk/runtime";
import type { AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { imageMediaType } from "../shared/image.ts";
import { inputPartsToModel } from "../shared/file-parts.ts";
import { chatFileLocatorSchema, type ChatFilePart, type ChatMessage, type chatBindingSchema } from "./contract.ts";
import { markdownCode, markdownLabel, markdownQuote } from "./markdown.ts";

type Binding = z.infer<typeof chatBindingSchema>;

export const chatFileRef = (source: ResourceRef, messageId: string, fileId: string): FileRef =>
  ({ source: { sessionId: source.sessionId, id: source.id, kind: source.kind }, locator: { messageId, fileId } });

/** Address every platform attachment through the Chat; no content is read. */
export function chatMessage(source: ResourceRef, { parts, quote, ...message }: MessagingMessage): ChatMessage {
  const address = (parts: MessagingMessage["parts"]) => parts.map(part => part.kind === "text" ? part
    : { ...part, ref: chatFileRef(source, message.id, part.id) });
  return { ...message, parts: address(parts), ...(quote ? { quote: { parts: address(quote.parts) } } : {}) };
}

/** Keep contiguous Markdown together for display; quoted files stay real attachments with a label inside the quote. */
export function chatMessageParts(message: ChatMessage, heading?: string): ChatMessage["parts"] {
  const parts: ChatMessage["parts"] = [];
  const text: string[] = heading ? [heading] : [];
  const flush = () => {
    if (text.length) parts.push({ kind: "text", text: text.join("\n\n") });
    text.length = 0;
  };
  for (const part of message.parts) {
    if (part.kind === "text") text.push(part.text);
    else { flush(); parts.push(part); }
  }
  if (message.quote?.parts.length) {
    const quote: string[] = message.replyTo ? [`Reply to ${markdownCode(message.replyTo)}`] : [];
    for (const part of message.quote.parts)
      quote.push(part.kind === "text" ? part.text : `*Attachment: ${markdownLabel(part.filename ?? part.mediaType)}*`);
    text.push(markdownQuote(quote.join("\n\n")));
    flush();
    parts.push(...message.quote.parts.filter((part): part is ChatFilePart => part.kind === "file"));
  }
  flush();
  return parts;
}

/** Chat file provider: the locator selects an attachment within the bound conversation. */
export async function* openChatFile(handle: MessagingHandle, binding: Binding, locator: unknown, signal: AbortSignal): AsyncIterable<Uint8Array> {
  const { messageId, fileId } = chatFileLocatorSchema.parse(locator);
  const { connectionId: _connectionId, ...address } = binding;
  yield* handle.openFile({ ...address, messageId, fileId }, { signal });
}

/** A visual observation is independent of the provider file used for saving or forwarding. */
export async function seeImage(content: ContentScope, source: AsyncIterable<Uint8Array>, signal: AbortSignal) {
  const bytes = await readImageBytes(source, signal, () => new MessagingError("unsupported", "The image exceeds the 32 MiB source limit for see."));
  const mediaType = imageMediaType(bytes);
  if (!mediaType) throw new MessagingError("unsupported", "The attachment is not a supported image format (PNG, JPEG, GIF, or WebP).");
  const image = await encodeImage({ bytes, mediaType }, signal);
  return { file: await content.stage(image.bytes), mediaType: image.mediaType, size: image.bytes.length };
}

/** Stage an image and identify its format from the captured bytes. */
async function captureImage(content: ContentScope, source: AsyncIterable<Uint8Array>, signal: AbortSignal) {
  let size = 0, headerSize = 0;
  const header = new Uint8Array(16);
  async function* capture() {
    for await (const chunk of source) {
      signal.throwIfAborted();
      size += chunk.length;
      const count = Math.min(header.length - headerSize, chunk.length);
      header.set(chunk.subarray(0, count), headerSize); headerSize += count;
      yield chunk;
    }
  }
  const file = await content.stage(capture());
  const mediaType = imageMediaType(header.subarray(0, headerSize));
  if (!mediaType) throw new MessagingError("unsupported", "The attachment is not a supported image format (PNG, JPEG, GIF, or WebP).");
  return { file, mediaType, size };
}

const reference = (part: ChatFilePart): Extract<AgentInputPart, { kind: "file-reference" }> => ({
  kind: "file-reference", ref: part.ref, mediaType: part.mediaType,
  ...(part.filename ? { filename: part.filename } : {}), ...(part.size === undefined ? {} : { size: part.size }),
});

/**
 * Agent input for received message parts: images become captured model files that keep their
 * reference; other attachments stay references. A failed capture keeps the reference and states the failure as text.
 */
export async function messageInputParts(messageParts: readonly ChatMessage["parts"][number][], open: (part: ChatFilePart) => AsyncIterable<Uint8Array>,
  content: ContentScope, signal: AbortSignal): Promise<AgentInputPart[]> {
  const parts: AgentInputPart[] = [];
  for (const part of messageParts) {
    if (part.kind === "text") { parts.push(part); continue; }
    if (!part.mediaType.startsWith("image/")) { parts.push(reference(part)); continue; }
    try {
      const captured = await captureImage(content, open(part), signal);
      parts.push({ kind: "file", ...captured, ref: part.ref, ...(part.filename ? { filename: part.filename } : {}) });
    } catch (error) {
      signal.throwIfAborted();
      parts.push(reference(part), { kind: "text", text: `Image '${part.filename ?? part.id}' could not be attached: ${error instanceof Error ? error.message : String(error)}` });
    }
  }
  return parts;
}

const messageHeader = (message: ChatMessage) =>
  `Message ${message.id} · ${markdownLabel(message.sender.name)} (${message.sender.role}) · ${message.sentAt}${message.replyTo && !message.quote?.parts.length ? ` · reply to ${message.replyTo}` : ""}${message.groupId ? ` · group ${message.groupId}` : ""}`;
/** Read results present attachments as references; `see` supplies image content on request. */
export function chatMessagesToModel(messages: readonly ChatMessage[]): ModelInputPart[] {
  return messages.flatMap(message =>
    inputPartsToModel(chatMessageParts(message, messageHeader(message)).map(part => part.kind === "text" ? part : reference(part))));
}

/** Send receipts return delivery metadata and attachment references without echoing submitted text. */
export function chatSendToModel(message: ChatMessage): ModelInputPart[] {
  const files = message.parts.filter((part): part is ChatFilePart => part.kind === "file");
  const receipt = [
    `Sent message ${message.id}`,
    message.sentAt,
    ...(message.replyTo ? [`reply to ${message.replyTo}`] : []),
    ...(message.groupId ? [`group ${message.groupId}`] : []),
    ...(files.length ? [`${files.length} ${files.length === 1 ? "attachment" : "attachments"}`] : []),
  ].join(" · ");
  return [{ kind: "text", text: receipt }, ...inputPartsToModel(files.map(reference))];
}

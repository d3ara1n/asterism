import { createHash } from "node:crypto";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ModelFilePart, ModelInputPart, ModelItem, ModelMediaModality } from "@asterism-app/sdk/contracts";
import type { ContentReader, PluginContext } from "@asterism-app/sdk/runtime";
import type { AttachmentPosition, RecordedAttachment } from "./recorded-attachment.ts";
import type { WorkItem } from "./work-projection.ts";
import { escapeAttribute, escapeText } from "./input-message.ts";
import { saveFileContent } from "../filesystem/save.ts";
import { modelMediaModality, MAX_INLINE_FILE_BYTES } from "../shared/model-media.ts";

const ATTACHMENT_BUDGET = 8 * 1024 * 1024;
const budgetReason = "The cumulative attachment size exceeded the 8 MiB model input budget.";

const key = (value: string) => createHash("sha256").update(value).digest("hex");
const safeName = (name: string) => name.split(/[\\/]/u).at(-1)?.replace(/[<>:"|?*\x00-\x1f]/gu, "_").replace(/^[. ]+|[. ]+$/gu, "").slice(-60) || "attachment";

function attachmentEnvelope(file: ModelFilePart, position: AttachmentPosition | undefined,
  description?: { reason: string; size?: number; path?: string; removed?: boolean }) {
  const tag = description?.removed ? "removed-attachment" : "attachment";
  let attrs = position ? ` record="${position.record}" part="${position.part}"` : "";
  attrs += ` filename="${escapeAttribute(file.filename ?? "attachment")}" media-type="${escapeAttribute(file.mediaType)}"`;
  if (description?.size !== undefined) attrs += ` size="${description.size}"`;
  if (description?.path !== undefined) attrs += ` path="${escapeAttribute(description.path)}"`;
  const text = description ? `<${tag}${attrs}>${escapeText(description.reason)}</${tag}>` : `<${tag}${attrs}/>`;
  return { kind: "text" as const, text };
}

/** Compaction has no tools to consume a local copy. Keep the attachment's position without opening its contents. */
export function describeAttachments(items: readonly WorkItem[]): ModelItem[] {
  return items.map(({ item, positions }) => {
    const describe = (part: ModelInputPart, index: number) => part.kind === "file"
      ? attachmentEnvelope(part, positions?.[index], { size: part.size, reason: "Context compaction uses attachment descriptions." })
      : part;
    if (item.kind === "output") return item;
    if (item.kind === "result") return { ...item, outcome: { ...item.outcome, model: item.outcome.model.map(describe) } };
    return { ...item, parts: item.parts.map(describe) };
  });
}

/** Derived working files carry a stable path while the original remains in the authorized content store. */
export function createAttachmentProjection(root: string, log?: Pick<PluginContext["log"], "error">) {
  return async (items: readonly WorkItem[], sessionId: string, content: ContentReader,
    modalities: readonly ModelMediaModality[], canRecall: boolean, signal: AbortSignal) => {
    const sessionRoot = join(root, key(sessionId));
    const sizes = new Map<string, number>();
    const sizeOf = async (part: ModelFilePart): Promise<number> => {
      const id = part.file["$asterism.content"];
      const cached = sizes.get(id);
      if (cached !== undefined) return cached;
      let size = content.size?.(part.file) ?? part.size;
      if (size === undefined) {
        size = 0;
        for await (const bytes of content.open(part.file)) {
          signal.throwIfAborted();
          size += bytes.length;
          if (size > MAX_INLINE_FILE_BYTES) break;
        }
      }
      sizes.set(id, size);
      return size;
    };
    const removed: RecordedAttachment[] = [];
    let remaining = ATTACHMENT_BUDGET;
    const projectFile = async (part: ModelFilePart, toolResult: boolean, position?: AttachmentPosition): Promise<ModelInputPart> => {
      signal.throwIfAborted();
      const modality = modelMediaModality(part.mediaType, toolResult);
      let reason = modality === undefined ? "This media type is not sent as native input by the Agent."
        : !modalities.includes(modality) ? `The current model is not configured for ${modality} input.` : undefined;
      let size = part.size;
      let phase: "size" | "copy" = "size";
      if (toolResult && reason) return attachmentEnvelope(part, position, { size, reason });
      try {
        const measured = await sizeOf(part);
        if (!reason && measured <= MAX_INLINE_FILE_BYTES) {
          // Count each occurrence, even when identical bytes share a content ID. Keep a contiguous newest suffix.
          remaining -= measured;
          if (remaining >= 0) return part;
          const recallable = canRecall && position !== undefined;
          if (recallable) removed.push({ ...position, attachment: part });
          return attachmentEnvelope(part, position, { size: measured, reason: budgetReason, removed: recallable });
        }
        reason ??= "The file exceeds the 8 MiB native input limit.";
        // A streaming size probe can stop at the limit rather than report the full length.
        if (content.size || measured <= MAX_INLINE_FILE_BYTES) size = measured;
        if (toolResult) return attachmentEnvelope(part, position, { size, reason });
        phase = "copy";
        const id = part.file["$asterism.content"];
        const path = join(sessionRoot, key(id), `file-${safeName(part.filename ?? "attachment")}`);
        const existing = await stat(path).catch(error => {
          if (error.code !== "ENOENT") throw error;
          return null;
        });
        if (!existing?.isFile() || existing.size !== size) {
          await mkdir(sessionRoot, { recursive: true, mode: 0o700 });
          size = await saveFileContent(path, content.open(part.file), signal);
          sizes.set(id, size);
        }
        return attachmentEnvelope(part, position, { size, reason, path });
      } catch (error) {
        signal.throwIfAborted();
        const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
        const message = phase === "size" ? "The attachment size could not be read from the content store."
          : code === "ENOSPC" ? "There is not enough disk space to prepare a local copy of the attachment."
          : "A local copy of the attachment could not be prepared.";
        log?.error(message, error);
        return attachmentEnvelope(part, position, { size, reason: reason ? `${reason}\n${message}` : message });
      }
    };
    const messages = new Array<ModelItem>(items.length);
    for (let i = items.length - 1; i >= 0; i--) {
      const { item, positions } = items[i]!;
      if (item.kind === "output") { messages[i] = item; continue; }
      const toolResult = item.kind === "result";
      const parts = [...(toolResult ? item.outcome.model : item.parts)];
      for (let j = parts.length - 1; j >= 0; j--) {
        const part = parts[j]!;
        if (part.kind !== "file") continue;
        const position = positions?.[j];
        parts[j] = await projectFile(part, toolResult, position);
        if (parts[j].kind === "file" && position) parts.splice(j, 0, { ...attachmentEnvelope(part, position), fileLabel: true });
      }
      messages[i] = toolResult ? { ...item, outcome: { ...item.outcome, model: parts } } : { ...item, parts };
    }
    return { messages, removed };
  };
}

export function agentAttachmentProjection(plugin: PluginContext) {
  const root = join(plugin.cacheDir, "attachments");
  // Session expiry happens at startup. Only remove derived data for absent sessions, not live tool paths.
  const retained = new Set(plugin.sessions.list().map(session => key(session.id)));
  const ready = readdir(root, { withFileTypes: true }).then(async entries => {
    for (const entry of entries) if (entry.isDirectory() && /^[a-f0-9]{64}$/u.test(entry.name) && !retained.has(entry.name))
      await rm(join(root, entry.name), { recursive: true, force: true });
  }).catch(error => { if (error.code !== "ENOENT") plugin.log.warn("Could not clean the attachment cache."); });
  plugin.lifetime.defer(() => ready);
  const project = createAttachmentProjection(root, plugin.log);
  return async (...args: Parameters<typeof project>) => { await ready; return project(...args); };
}

import { prepareUpload } from "./upload-image.ts";
import { type ContentRef, type UiText, fileMediaType } from "@asterism-app/sdk/contracts";
import type { AgentInputPart } from "@asterism-app/builtin-api/contracts";
import type { RendererContentInput, ContentReader } from "@asterism-app/sdk/renderer";
import type { InputPrediction } from "../data.ts";
import { mediaMessages } from "../../messages/media.ts";

export const composerTextLimit = 100_000;

/** Preview islands share a key space across editors and can outlive the attachment. */
let nextFileId = 0;
interface DraftFile { id: number; part: Exclude<AgentInputPart, { kind: "text" }> }
/** A file accepted into the current addition but not yet in the editor's hold; it keeps its `id` when it becomes a `DraftFile`. */
export interface PendingFile { id: number; name: string; mediaType: string }
/** `batch` changes whenever the file list is replaced as a whole (restore, send, close), as opposed to single additions and removals. */
interface DraftState {
  text: string; files: readonly DraftFile[]; uploads: readonly PendingFile[]; batch: number;
  uploading: boolean; locked: boolean; error: UiText | null;
  /** A successful send can clear the editor before the next Agent view arrives. */
  answeredReplyId: string | null;
}

function draftParts(state: DraftState, trim: boolean): AgentInputPart[] {
  const text = trim ? state.text.trim() : state.text;
  return [...(text ? [{ kind: "text" as const, text }] : []), ...state.files.map(file => file.part)];
}

/** Whitespace occupies the editor even when it cannot be sent. A prediction never becomes part of a saved draft. */
export function composerContent(state: DraftState, prediction: InputPrediction) {
  const empty = !state.text && !state.files.length && !state.uploading;
  const visible = empty && prediction?.replyId !== state.answeredReplyId ? prediction : null;
  const hasDraft = !!state.text.trim() || !!state.files.length;
  const pending: AgentInputPart[] | null = hasDraft ? draftParts(state, false)
    : visible?.status === "ready" ? [{ kind: "text", text: visible.text }] : null;
  return { visible, hasDraft, pending };
}

/** The running addition: cancellation stops later files, and `staging` is the one file currently being handed to the hold. */
interface Upload { cancelled: boolean; staging: { id: number; controller: AbortController } | null }

/** Hand off the original part sequence and retain stored files before the source can disappear. */
export async function copyDraft(parts: readonly AgentInputPart[], source: ContentReader, content: RendererContentInput) {
  try {
    const copied = structuredClone([...parts]);
    const refs = copied.flatMap(part => part.kind === "file" ? [part.file] : []);
    if (refs.length) await content.retain(refs, source);
    return { parts: copied, content };
  } catch (error) { await content.close(); throw error; }
}
export type CopiedDraft = Awaited<ReturnType<typeof copyDraft>>;

/** Drafts belong to the interaction module, independently of Composer mounting; content access eligibility travels only with the submission envelope. */
export function createMessageDraft(createContent: () => RendererContentInput) {
  let state: DraftState = { text: "", files: [], uploads: [], batch: 0, uploading: false, locked: false, error: null, answeredReplyId: null };
  let content: RendererContentInput | undefined;
  let upload: Upload | undefined;
  const listeners = new Set<() => void>();
  const change = (value: Partial<DraftState>) => { state = { ...state, ...value }; for (const listener of listeners) listener(); };
  const input = () => content ??= createContent();
  const releaseUnused = (hold: RendererContentInput, ref: ContentRef) => {
    if (content === hold && !state.files.some(({ part }) => part.kind === "file" && part.file["$asterism.content"] === ref["$asterism.content"]))
      void hold.release(ref).catch(() => {});
  };
  const cancelUpload = () => {
    if (!upload) return;
    upload.cancelled = true; upload.staging?.controller.abort();
  };
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setText: (text: string) => { if (!state.locked) change({ text }); },
    lock: (locked: boolean) => { if (state.locked !== locked) change({ locked }); },
    content: input,
    parts: (trim = true) => draftParts(state, trim),
    restore(value: CopiedDraft) {
      // The composer edits one text body and an ordered list of attachments.
      const text = value.parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n");
      const files = value.parts.filter(part => part.kind !== "text").map(part => ({ id: nextFileId++, part }));
      void content?.close(); content = value.content;
      change({ text, files, batch: state.batch + 1, error: null });
    },
    async add(files: readonly File[], reportError: (error: UiText) => void = error => change({ error })) {
      if (state.locked || state.uploading || !files.length) return;
      const pending = files.map(file => ({
        file, entry: { id: nextFileId++, name: file.name, mediaType: fileMediaType(file) },
      }));
      const current: Upload = { cancelled: false, staging: null }; upload = current;
      change({ uploading: true, uploads: pending.map(item => item.entry), error: null });
      try {
        for (const { entry, file } of pending) {
          if (current.cancelled) break;
          if (!state.uploads.some(item => item.id === entry.id)) continue;
          const controller = new AbortController(); current.staging = { id: entry.id, controller };
          const hold = input();
          let ref: ContentRef, prepared: File;
          try {
            prepared = await prepareUpload(file, entry.mediaType, controller.signal);
            controller.signal.throwIfAborted();
            ref = await hold.stage(prepared, { signal: controller.signal });
          } catch (error) { if (controller.signal.aborted) continue; throw error; }
          finally { current.staging = null; }
          // A file removed or cancelled while staging does not enter the editor, even if staging finished anyway.
          if (controller.signal.aborted) { releaseUnused(hold, ref); continue; }
          change({
            files: [...state.files, { id: entry.id, part: { kind: "file", file: ref, mediaType: fileMediaType(prepared),
              size: prepared.size, ...(prepared.name ? { filename: prepared.name } : {}) } }],
            uploads: state.uploads.filter(item => item.id !== entry.id),
          });
        }
      } catch { if (!current.cancelled) reportError(mediaMessages.failed); }
      finally { if (upload === current) { upload = undefined; change({ uploading: false, uploads: [] }); } }
    },
    cancelUpload,
    /** Withdraws one pending file: a queued file is skipped and the file being staged is aborted; the rest of the addition continues. */
    removeUpload(id: number) {
      if (state.locked) return;
      if (upload?.staging?.id === id) upload.staging.controller.abort();
      change({ uploads: state.uploads.filter(item => item.id !== id) });
    },
    remove(index: number) {
      if (state.locked || state.uploading) return;
      const removed = state.files[index]?.part;
      change({ files: state.files.filter((_, i) => i !== index), error: null });
      if (!state.files.length) { void content?.close(); content = undefined; }
      else if (content && removed?.kind === "file") releaseUnused(content, removed.file);
    },
    accepted(text = "", answeredReplyId = state.answeredReplyId) {
      void content?.close(); content = undefined;
      change({ text, files: [], batch: state.batch + 1, error: null, answeredReplyId });
    },
    async close() {
      cancelUpload();
      await content?.close(); content = undefined;
      change({ text: "", files: [], uploads: [], batch: state.batch + 1, error: null });
    },
  };
}
export type MessageDraft = ReturnType<typeof createMessageDraft>;

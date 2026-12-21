import { isFileDrag } from "./file-drop";
import { TooltipHint, IconButton, Attachment, AttachmentGroup, AttachmentContent, AttachmentTitle, AttachmentActions, AttachmentAction, AttachmentTrigger, Tooltip, TooltipTrigger, TooltipContent, Spinner, Alert, AlertDescription, commonMessages, cn } from "@asterism-app/sdk/ui";
import { lazy, Suspense, useRef, useSyncExternalStore, type ClipboardEvent, type DragEvent } from "react";
import { AnimatePresence, motion, useReducedMotion, type MotionProps } from "motion/react";
import { IslandPanel, useI18n, useRendererIsland, type ContentReader } from "@asterism-app/sdk/renderer";
import { type ModelFilePart, type UiText, previewsAsImage } from "@asterism-app/sdk/contracts";
import { inputFileName } from "@asterism-app/builtin-api/contracts";
import { File as FileIcon, Image as ImageIcon, Paperclip, X } from "lucide-react";
import { mediaMessages } from "../../messages/media";
import type { MessageDraft, PendingFile } from "./draft";
import { previewable, usePartImage, type InputFile } from "../../shared/attachments";
import { conversationEase, immediateTransition } from "./motion";
import shared from "../../shared/shared.module.css";
import styles from "./composer.module.css";

const ImageViewer = lazy(() => import("../../shared/ImageViewer"));

/** The island owns an independent object URL so a loaded image survives tooltip dismissal and draft removal. */
function DraftImagePreview({ part, content }: { part: InputFile; content: ContentReader }) {
  const i18n = useI18n();
  const preview = usePartImage(part, content);
  const name = inputFileName(part);
  if (!preview || preview.failed || !part.mediaType) return <IslandPanel title={name}>
    <Alert variant="destructive"><AlertDescription>{i18n.text(mediaMessages.unavailable)}</AlertDescription></Alert>
  </IslandPanel>;
  const loading = <IslandPanel title={name}><Spinner role="status" aria-label={i18n.text(commonMessages.loading)} /></IslandPanel>;
  return preview.url ? <Suspense fallback={loading}>
    <ImageViewer title={name} mediaType={part.mediaType} src={preview.url} />
  </Suspense> : loading;
}

/** Hover reads staged content only. Opening a file reference requires an explicit click. */
function DraftFileDetails({ part, content }: { part: ModelFilePart; content: ContentReader }) {
  const i18n = useI18n();
  const preview = usePartImage(part, content);
  return <div className={styles.fileDetails}>
    {preview && (preview.failed
      ? <p>{i18n.text(mediaMessages.unavailable)}</p>
      : preview.url
        ? <img src={preview.url} alt="" className={styles.filePreviewImage} onError={preview.fail} />
        : <Spinner />)}
    <p className={shared.breakAll}>{inputFileName(part)}</p>
    {part.filename && <p>{part.mediaType}</p>}
  </div>;
}

/** One card from acceptance to completion: a pending file is dimmed under a sweeping sheen and its remove action cancels the addition. */
function DraftFile({ id, file, content, disabled, onRemove }: {
  id: number; file: { part: InputFile } | { pending: PendingFile }; content: ContentReader; disabled: boolean; onRemove(): void;
}) {
  const i18n = useI18n();
  const island = useRendererIsland();
  const reducedMotion = useReducedMotion() === true;
  const pending = "pending" in file ? file.pending : null;
  const part = "part" in file ? file.part : null;
  const name = part ? inputFileName(part) : pending!.name || pending!.mediaType;
  const filename = part ? part.filename : pending!.name;
  const dot = filename?.lastIndexOf(".") ?? -1;
  const extension = dot > 0 ? name.slice(dot) : "";
  const isImage = part ? previewable(part) : previewsAsImage(pending!.mediaType);
  const Icon = isImage ? ImageIcon : FileIcon;
  const openPreview = isImage && part ? (origin: HTMLElement) => island.open({
    key: `draft-image:${id}`, label: name, icon: <ImageIcon size={16} />, size: "content", origin,
    render: () => <DraftImagePreview part={part} content={content} />,
  }) : null;
  const action = i18n.text(pending ? mediaMessages.cancel : mediaMessages.remove);
  return <Attachment size="xs" state={pending ? "uploading" : "done"}
    className={cn(styles.draftFile, pending && styles.draftFilePending)}>
    {/* Staging reports no progress, so the sheen marks activity rather than a fraction. */}
    <AnimatePresence initial={false}>
      {pending && !reducedMotion && <motion.span key="sheen" aria-hidden className={styles.draftFileSheen}
        style={{ backgroundImage: "linear-gradient(90deg, transparent 0%, color-mix(in oklab, var(--foreground) 10%, transparent) 50%, transparent 100%)", backgroundSize: "200% 100%" }}
        initial={{ opacity: 0 }} animate={{ opacity: 1, backgroundPosition: ["150% 0%", "-50% 0%"] }} exit={{ opacity: 0 }}
        transition={{ opacity: { duration: 0.2 }, backgroundPosition: { duration: 1.4, ease: "linear", repeat: Infinity } }} />}
    </AnimatePresence>
    <Icon size={14} className={cn(styles.draftFileIcon, pending && styles.draftFilePendingDim)} />
    <AttachmentContent className={cn(styles.draftFileContent, pending && styles.draftFilePendingDim)}>
      <AttachmentTitle className={styles.draftFileTitle}>
        <span className={shared.truncate}>{extension ? name.slice(0, dot) : name}</span>
        {extension && <span className={styles.draftFileExtension}>{extension}</span>}
      </AttachmentTitle>
    </AttachmentContent>
    <Tooltip>
      <TooltipTrigger asChild><AttachmentTrigger
        aria-label={openPreview ? `${i18n.text(mediaMessages.preview)}: ${name}` : pending ? `${name}, ${i18n.text(mediaMessages.uploading)}` : name}
        onClick={openPreview ? event => { void openPreview(event.currentTarget); } : undefined} /></TooltipTrigger>
      <TooltipContent side="top" aria-label={name}>
        <div className={shared.tooltipScroll}>
          {part?.kind === "file" ? <DraftFileDetails part={part} content={content} /> : <p>{name}</p>}
        </div>
      </TooltipContent>
    </Tooltip>
    <AttachmentActions><TooltipHint content={action}><AttachmentAction type="button" className={styles.draftFileRemove} disabled={disabled} onClick={onRemove}
      aria-label={`${action}: ${name}`}><X /></AttachmentAction></TooltipHint></AttachmentActions>
  </Attachment>;
}

/** Single additions grow into the row and removals fold out of it; clipping applies only while the width moves, so focus rings stay visible at rest. */
function fileMotion(reducedMotion: boolean): MotionProps {
  if (reducedMotion) return { initial: { width: 0, opacity: 0 }, animate: { width: "auto", opacity: 1 }, exit: { width: 0, opacity: 0 }, transition: immediateTransition };
  return {
    initial: { width: 0, opacity: 0, scale: 0.9, overflow: "hidden" },
    animate: { width: "auto", opacity: 1, scale: 1, transitionEnd: { overflow: "visible" }, transition: {
      width: { duration: 0.18, ease: conversationEase },
      opacity: { duration: 0.16, delay: 0.06, ease: conversationEase },
      scale: { duration: 0.2, delay: 0.06, ease: conversationEase },
    } },
    // The file fades first; its neighbours close the gap behind it.
    exit: { width: 0, opacity: 0, scale: 0.9, overflow: "hidden", transition: {
      opacity: { duration: 0.12, ease: "easeIn" },
      scale: { duration: 0.14, ease: "easeIn" },
      width: { duration: 0.18, delay: 0.08, ease: conversationEase },
    } },
  };
}

export function DraftFiles({ draft, disabled, className }: { draft: MessageDraft; disabled: boolean; className?: string }) {
  const state = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const reducedMotion = useReducedMotion() === true;
  // Spacing lives inside each item so a folded item takes no room; the group itself has no gap.
  return <AttachmentGroup className={cn(styles.draftFileGroup, className)} style={{ scrollbarWidth: "thin" }}>
    {/* A whole-list replacement switches at once with the editor text; only single additions and removals animate.
        Completed and pending files render as one keyed list, so a file that finishes keeps its card. */}
    <AnimatePresence key={state.batch} initial={false}>
      {[...state.files.map(({ id, part }) => ({ id, file: { part } })), ...state.uploads.map(pending => ({ id: pending.id, file: { pending } }))]
        .map(({ id, file }) => <motion.div key={id} className={styles.draftFileMotion} {...fileMotion(reducedMotion)}>
          <div className={styles.draftFileSpacer}>
            <DraftFile id={id} file={file} content={draft.content()} disabled={disabled || ("part" in file && state.uploading)} onRemove={() => {
              if ("pending" in file) { draft.removeUpload(id); return; }
              // Resolve the position at click time; a leaving item no longer matches and does nothing.
              const index = draft.getSnapshot().files.findIndex(item => item.id === id);
              if (index >= 0) draft.remove(index);
            }} />
          </div>
        </motion.div>)}
    </AnimatePresence>
  </AttachmentGroup>;
}

export function DraftFileError({ draft, className }: { draft: MessageDraft; className?: string }) {
  const state = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const i18n = useI18n();
  return state.error && <p role="alert" className={cn("type-caption", shared.destructive, className)}>{i18n.text(state.error)}</p>;
}
type FileErrorHandler = (error: UiText) => void;

export function AttachFiles({ draft, disabled, onError }: {
  draft: MessageDraft; disabled: boolean; onError?: FileErrorHandler;
}) {
  const state = useSyncExternalStore(draft.subscribe, draft.getSnapshot);
  const input = useRef<HTMLInputElement>(null);
  const i18n = useI18n();
  return <div className={styles.attachFiles}>
    <input ref={input} type="file" multiple className={styles.hiddenInput} disabled={disabled || state.uploading}
      onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void draft.add(files, onError); }} />
    <IconButton type="button" variant="ghost" size="icon-sm" disabled={disabled || state.uploading} onClick={() => input.current?.click()}
      label={i18n.text(mediaMessages.attach)}><Paperclip /></IconButton>
  </div>;
}
/** Files are accepted by the conversation entry point, preventing propagation to workbench creation routing; plain-text paste retains input behavior. */
export function fileInputEvents(draft: MessageDraft, disabled: boolean, onError?: FileErrorHandler) {
  const blocked = () => disabled || draft.getSnapshot().locked || draft.getSnapshot().uploading;
  return {
    onPaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData.files);
      if (!files.length) return;
      event.preventDefault(); event.stopPropagation();
      if (!blocked()) void draft.add(files, onError);
    },
    onDragOver(event: DragEvent) {
      if (!isFileDrag(event.dataTransfer.types)) return;
      event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = blocked() ? "none" : "copy";
    },
    onDrop(event: DragEvent) {
      if (!isFileDrag(event.dataTransfer.types)) return;
      event.preventDefault(); event.stopPropagation();
      if (blocked()) return;
      if (Array.from(event.dataTransfer.items).some(item => item.webkitGetAsEntry()?.isDirectory)) {
        onError?.(mediaMessages.folderDrop); return;
      }
      void draft.add(Array.from(event.dataTransfer.files), onError);
    },
  };
}

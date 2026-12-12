import { DialogSlot, formatFileSize, TooltipHint, useDelayedBusy, Tooltip, TooltipContent, TooltipTrigger, StatefulButton, StatefulIconButton, Attachment, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription, AttachmentActions, AttachmentAction, AttachmentTrigger, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, Spinner, cn } from "@asterism-app/sdk/ui";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { toast } from "sonner";
import { useI18n, useRendererApplication, type ContentReader, type I18n } from "@asterism-app/sdk/renderer";
import { previewsAsImage, type ModelFilePart } from "@asterism-app/sdk/contracts";
import { inputFileName, type AgentInputPart } from "@asterism-app/builtin-api/contracts";
import { Download, File as FileIcon, FileArchive, FileAudio, FileText, FileVideo, Image as ImageIcon, ImageOff } from "lucide-react";
import { PdfPreviewDialog } from "./pdf-preview-dialog";
import { mediaMessages as messages } from "../messages/media";
import styles from "./shared.module.css";

export type InputFile = Exclude<AgentInputPart, { kind: "text" }>;
type Preview = { url?: string; failed?: boolean; fail(): void };

/** Read a stream into an object URL while mounted; unmounting stops the read and releases the URL. */
function useStreamImage(key: string | null, mediaType: string | undefined, open: () => AsyncIterable<Uint8Array>): Preview {
  const [preview, setPreview] = useState<{ url?: string; failed?: boolean }>({});
  const opener = useRef(open);
  opener.current = open;
  useEffect(() => {
    setPreview({});
    if (key === null || !mediaType || !previewsAsImage(mediaType)) return;
    let active = true, url: string | undefined;
    const iterator = opener.current()[Symbol.asyncIterator]();
    void (async () => {
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      for (let next = await iterator.next(); !next.done; next = await iterator.next()) {
        if (!active) return;
        chunks.push(Uint8Array.from(next.value));
      }
      if (!active) return;
      url = URL.createObjectURL(new Blob(chunks, { type: mediaType }));
      setPreview({ url });
    })().catch(() => { if (active) setPreview({ failed: true }); });
    return () => { active = false; void iterator.return?.(); if (url) URL.revokeObjectURL(url); };
  }, [key, mediaType]);
  return { ...preview, fail: () => setPreview({ failed: true }) };
}
export function useFileImage(part: ModelFilePart, content: ContentReader): Preview {
  return useStreamImage(part.file["$asterism.content"], part.mediaType, () => content.open(part.file));
}

/** Image content and image references preview through their owning content source. */
export function previewable(part: InputFile): boolean {
  return !!part.mediaType && previewsAsImage(part.mediaType);
}
function useOpener(part: InputFile, content: ContentReader) {
  const application = useRendererApplication();
  return () => part.kind === "file" ? content.open(part.file) : application.files.open(part.ref);
}
/** The image preview of a part, or undefined when the part does not preview as an image. */
function usePartImage(part: InputFile, content: ContentReader): Preview | undefined {
  const enabled = previewable(part);
  const key = !enabled ? null : part.kind === "file" ? part.file["$asterism.content"] : JSON.stringify(part.ref);
  const preview = useStreamImage(key, part.mediaType, useOpener(part, content));
  return enabled ? preview : undefined;
}
function previewsAsPdf(part: InputFile): boolean {
  return part.mediaType === "application/pdf" || /\.pdf$/iu.test(inputFileName(part));
}
function partKey(part: InputFile, index: number) {
  return `${part.kind === "file" ? part.file["$asterism.content"] : JSON.stringify(part.ref)}:${index}`;
}
function fileDetails(i18n: I18n, part: InputFile) {
  return [part.mediaType, part.size === undefined ? undefined : formatFileSize(i18n, part.size)].filter(Boolean).join(" · ");
}
function FileTypeIcon({ mediaType }: { mediaType?: string }) {
  const type = mediaType ?? "";
  const Icon = type.startsWith("image/") ? ImageIcon : type.startsWith("audio/") ? FileAudio : type.startsWith("video/") ? FileVideo
    : /zip|compressed|tar|gzip|7z|rar/u.test(type) ? FileArchive : type.startsWith("text/") || /pdf|json|xml|document|markdown/u.test(type) ? FileText : FileIcon;
  return <Icon />;
}

/** Save through the native dialog; unmounting cancels an unfinished transfer, which keeps the previous destination. Outcomes are reported as toasts. */
function useSave(name: string, open: () => AsyncIterable<Uint8Array>) {
  const application = useRendererApplication(), i18n = useI18n();
  const [saving, setSaving] = useState(false);
  const mounted = useRef<AbortController | null>(null);
  useEffect(() => { const controller = new AbortController(); mounted.current = controller; return () => controller.abort(); }, []);
  const save = async () => {
    const signal = mounted.current?.signal;
    if (saving || !signal) return;
    setSaving(true);
    async function* source() {
      for await (const chunk of open()) { signal!.throwIfAborted(); yield chunk; }
    }
    try {
      if (await application.files.save(name, source()) && !signal.aborted) toast.success(i18n.formatMessage(messages.saved, { name }));
    } catch (error) {
      if (!signal.aborted) toast.error(error instanceof Error ? error.message : i18n.text(messages.saveFailed));
    } finally { if (!signal.aborted) setSaving(false); }
  };
  return { saving, save };
}

function PreviewDialog({ open, onOpenChange, name, details, url, onError, saving, save }: {
  open: boolean; onOpenChange(open: boolean): void; name: string; details: string; url: string; onError(): void; saving: boolean; save(): void;
}) {
  const i18n = useI18n();
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="preview">
      <DialogHeader><DialogTitle className={styles.breakAll}>{name}</DialogTitle><DialogDescription>{details}</DialogDescription></DialogHeader>
      <img src={url} alt={name} className={styles.previewImage} onError={onError} />
      <div className={styles.dialogFooterEnd}><StatefulButton variant="outline" busy={saving} onClick={save}>
        <Download data-icon="inline-start" />{i18n.text(messages.saveAs)}
      </StatefulButton></div>
    </DialogContent>
  </Dialog>;
}

/** The full-surface preview trigger owns the file details hint, rather than the text underneath it. */
function FilePreviewTrigger({ name, details, label, onOpen }: { name: string; details: string; label: string; onOpen(): void }) {
  return <Tooltip>
    <TooltipTrigger asChild><AttachmentTrigger aria-label={label} onClick={onOpen} /></TooltipTrigger>
    <TooltipContent className={styles.tooltipWrap}>
      <div className={styles.tooltipScroll}>
        <p>{name}</p><p>{details}</p>
      </div>
    </TooltipContent>
  </Tooltip>;
}

/** A standalone file result, such as a tool output: images show a large preview card, other files a file card. */
export function FilePreview({ part, content }: { part: InputFile; content: ContentReader }) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const preview = usePartImage(part, content);
  const name = inputFileName(part), details = fileDetails(i18n, part);
  const openFile = useOpener(part, content);
  const { saving, save } = useSave(name, openFile);
  const showSaving = useDelayedBusy(saving);
  const failure = preview?.failed ? i18n.text(messages.unavailable) : null;
  const pdf = !preview && previewsAsPdf(part);
  const canPreview = !!preview?.url || pdf;
  return <>
    <Attachment state={failure ? "error" : preview && !preview.url ? "processing" : "done"} orientation={preview ? "vertical" : "horizontal"} className={styles.filePreviewCard}>
      <AttachmentMedia variant={preview?.url ? "image" : "icon"}>
        {preview?.url ? <img src={preview.url} alt={name} onError={preview.fail} />
          : preview && !preview.failed ? <Spinner /> : <FileTypeIcon mediaType={part.mediaType} />}
      </AttachmentMedia>
      <AttachmentContent>
        <TooltipHint content={canPreview ? undefined : name}><AttachmentTitle>{name}</AttachmentTitle></TooltipHint>
        <TooltipHint content={canPreview ? undefined : failure ?? details}><AttachmentDescription>{failure ?? details}</AttachmentDescription></TooltipHint>
      </AttachmentContent>
      {canPreview && <FilePreviewTrigger name={name} details={failure ?? details}
        label={i18n.text(pdf ? messages.pdfPreview : messages.preview)} onOpen={() => setOpen(true)} />}
      <AttachmentActions><TooltipHint content={i18n.text(messages.saveAs)}><AttachmentAction aria-label={i18n.text(messages.saveAs)}
        aria-busy={saving || undefined} onClick={() => { if (!saving) void save(); }}>{showSaving ? <Spinner /> : <Download />}</AttachmentAction></TooltipHint></AttachmentActions>
    </Attachment>
    {preview?.url && <PreviewDialog open={open} onOpenChange={setOpen} name={name} details={details} url={preview.url} onError={preview.fail}
      saving={saving} save={() => void save()} />}
    <DialogSlot>{pdf && open && <PdfPreviewDialog key={partKey(part, 0)} onOpenChange={setOpen} name={name} details={details} openFile={openFile}
      saving={saving} save={() => void save()} />}</DialogSlot>
  </>;
}

/**
 * Attachments of a message, kept apart from its text: images form a wrapping row of thumbnails, other files follow as compact rows.
 * Order is preserved within each kind. A single image keeps its aspect ratio within a bounded size; several images share square tiles.
 */
export function MessageAttachments({ parts, content, align = "start", className, ...props }: Omit<ComponentProps<"div">, "content"> & {
  parts: readonly InputFile[]; content: ContentReader; align?: "start" | "end";
}) {
  if (!parts.length) return null;
  const images = parts.filter(previewable), files = parts.filter(part => !previewable(part));
  return <div data-slot="message-attachments" className={cn(styles.messageAttachments, align === "end" && styles.messageAttachmentsEnd, className)} {...props}>
    {images.length > 0 && <div className={cn(styles.imageTiles, align === "end" && styles.imageTilesEnd)}>
      {images.map((part, index) => <ImageTile key={partKey(part, index)} part={part} content={content} single={images.length === 1} />)}
    </div>}
    {files.map((part, index) => <FileRow key={partKey(part, index)} part={part} content={content} />)}
  </div>;
}

function ImageTile({ part, content, single }: { part: InputFile; content: ContentReader; single: boolean }) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false), [loaded, setLoaded] = useState(false);
  const preview = usePartImage(part, content)!;
  const name = inputFileName(part), details = fileDetails(i18n, part);
  const { saving, save } = useSave(name, useOpener(part, content));
  const shown = preview.url && !preview.failed;
  return <div className={cn(styles.imageTile,
    single ? (shown && loaded ? styles.imageTileSingleLoaded : styles.imageTileSinglePending) : styles.imageTileSquare)}>
    <TooltipHint content={name}><button type="button" disabled={!shown} aria-label={`${i18n.text(messages.preview)}: ${name}`} onClick={() => setOpen(true)}
      className={styles.imageTileTrigger}>
      {shown ? <img src={preview.url} alt={name} onLoad={() => setLoaded(true)} onError={preview.fail}
        className={cn(styles.imageTileImg,
          single ? styles.imageTileImgSingle : styles.imageTileImgGrid, loaded ? styles.imageTileImgVisible : styles.imageTileImgHidden)} />
        : preview.failed ? <ImageOff size={20} aria-label={i18n.text(messages.unavailable)} />
        : <span className={cn(styles.imageTilePlaceholder, styles.pulse)} aria-hidden="true" />}
    </button></TooltipHint>
    <StatefulIconButton type="button" variant="secondary" size="icon-xs" label={`${i18n.text(messages.saveAs)}: ${name}`} tooltip={i18n.text(messages.saveAs)}
      busy={saving} onClick={() => void save()}
      className={cn(styles.imageTileSave, saving && styles.imageTileSaveVisible)}>
      <Download />
    </StatefulIconButton>
    {shown && <PreviewDialog open={open} onOpenChange={setOpen} name={name} details={details} url={preview.url!} onError={preview.fail}
      saving={saving} save={() => void save()} />}
  </div>;
}

function FileRow({ part, content }: { part: InputFile; content: ContentReader }) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const name = inputFileName(part), details = fileDetails(i18n, part), pdf = previewsAsPdf(part);
  const openFile = useOpener(part, content);
  const { saving, save } = useSave(name, openFile);
  const showSaving = useDelayedBusy(saving);
  return <>
    <Attachment size="sm" className={styles.fileRow}>
      <AttachmentMedia variant="icon"><FileTypeIcon mediaType={part.mediaType} /></AttachmentMedia>
      <AttachmentContent>
        <TooltipHint content={pdf ? undefined : name}><AttachmentTitle>{name}</AttachmentTitle></TooltipHint>
        <TooltipHint content={pdf ? undefined : details}><AttachmentDescription>{details}</AttachmentDescription></TooltipHint>
      </AttachmentContent>
      {pdf && <FilePreviewTrigger name={name} details={details}
        label={`${i18n.text(messages.pdfPreview)}: ${name}`} onOpen={() => setOpen(true)} />}
      <AttachmentActions><TooltipHint content={i18n.text(messages.saveAs)}><AttachmentAction aria-label={`${i18n.text(messages.saveAs)}: ${name}`}
        aria-busy={saving || undefined} onClick={() => { if (!saving) void save(); }}>{showSaving ? <Spinner /> : <Download />}</AttachmentAction></TooltipHint></AttachmentActions>
    </Attachment>
    <DialogSlot>{pdf && open && <PdfPreviewDialog key={partKey(part, 0)} onOpenChange={setOpen} name={name} details={details} openFile={openFile}
      saving={saving} save={() => void save()} />}</DialogSlot>
  </>;
}

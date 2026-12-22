import { imageMediaType } from "./image";
import { DialogSlot, formatFileSize, TooltipHint, useDelayedBusy, useLifetimeSignal, Tooltip, TooltipContent, TooltipTrigger, StatefulButton, StatefulIconButton, Attachment, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription, AttachmentActions, AttachmentAction, AttachmentTrigger, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, EmptyState, Spinner, StatusIcon, commonMessages, cn } from "@asterism-app/sdk/ui";
import { useCallback, useState, type ComponentProps } from "react";
import { toast } from "sonner";
import { useI18n, useRendererApplication, type ContentReader, type I18n } from "@asterism-app/sdk/renderer";
import type { ContentRef, ModelFilePart, UiText } from "@asterism-app/sdk/contracts";
import { inputFileName } from "@asterism-app/builtin-api/contracts";
import { Download, File as FileIcon, FileArchive, FileAudio, FileText, FileVideo, Image as ImageIcon, ImageOff } from "lucide-react";
import { AttachmentPreview } from "./attachment-preview";
import { inlineImage, previewKind, type InputFile } from "./preview-kind";
import { previewLabels, useThumbnail, usePreview } from "./preview";
import { mediaMessages as messages } from "../messages/media";
import styles from "./shared.module.css";

export type { InputFile } from "./preview-kind";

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

/** A browser download request does not confirm that the file was saved. */
function useSave(name: string, part: InputFile, content: ContentReader) {
  const application = useRendererApplication(), i18n = useI18n();
  const [saving, setSaving] = useState(false);
  const lifetime = useLifetimeSignal();
  const save = async () => {
    const signal = lifetime();
    if (saving || signal.aborted) return;
    setSaving(true);
    try {
      const source = part.kind === "file" ? { content, ref: part.file } : { file: part.ref };
      const result = await application.files.deliver(name, source, signal);
      if (signal.aborted || result === "cancelled") return;
      if (result === "requested") toast.info(i18n.formatMessage(messages.downloadRequested, { name }));
      else toast.success(i18n.formatMessage(messages.saved, { name }));
    } catch (error) {
      if (!signal.aborted) toast.error(error instanceof Error ? error.message : i18n.text(messages.saveFailed));
    } finally { if (!signal.aborted) setSaving(false); }
  };
  return { saving, save };
}

/** The save operation belongs to the attachment, not the preview or its availability. */
function useAttachment(part: InputFile, content: ContentReader) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const name = inputFileName(part), details = fileDetails(i18n, part);
  const { saving, save } = useSave(name, part, content);
  const kind = previewKind(part);
  const label = kind ? `${i18n.text(previewLabels[kind])}: ${name}` : undefined;
  const dialog = <DialogSlot>{open && kind && <Dialog open onOpenChange={setOpen}>
    <DialogContent size="preview" className={kind === "pdf" ? styles.pdfDialog : undefined}>
      <DialogHeader><DialogTitle className={styles.breakAll}>{name}</DialogTitle><DialogDescription>{details}</DialogDescription></DialogHeader>
      <div className={styles.dialogPreviewBody}><AttachmentPreview part={part} content={content} kind={kind} /></div>
      <div className={styles.dialogFooterEnd}><StatefulButton variant="outline" busy={saving} onClick={() => void save()}>
        <Download data-icon="inline-start" />{i18n.text(messages.saveAs)}
      </StatefulButton></div>
    </DialogContent>
  </Dialog>}</DialogSlot>;
  return { name, details, saving, save, label, openPreview: () => setOpen(true), dialog };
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

/** Stored images can show thumbnails. File references remain rows until the user opens or saves them. */
export function FilePreview({ part, content, compact = false }: { part: InputFile; content: ContentReader; compact?: boolean }) {
  const i18n = useI18n();
  const { name, details, saving, save, label, openPreview, dialog } = useAttachment(part, content);
  const showSaving = useDelayedBusy(saving);
  const image = inlineImage(part);
  const preview = useThumbnail(content, image ? part.file : undefined);
  const description = preview.error ? i18n.text(preview.error) : details;
  return <>
    <Attachment state={preview.error ? "error" : image && !preview.value ? "processing" : "done"} size={compact ? "sm" : "default"}
      orientation={image ? "vertical" : "horizontal"} className={compact ? styles.fileRow : styles.filePreviewCard}>
      <AttachmentMedia variant={preview.value ? "image" : "icon"}>
        {preview.value ? <img src={preview.value} alt={name} onError={preview.fail} />
          : image && !preview.error ? <Spinner /> : <FileTypeIcon mediaType={part.mediaType} />}
      </AttachmentMedia>
      <AttachmentContent>
        <TooltipHint content={label ? undefined : name}><AttachmentTitle>{name}</AttachmentTitle></TooltipHint>
        <TooltipHint content={label ? undefined : description}><AttachmentDescription>{description}</AttachmentDescription></TooltipHint>
      </AttachmentContent>
      {label && <FilePreviewTrigger name={name} details={description} label={label} onOpen={openPreview} />}
      <AttachmentActions><TooltipHint content={i18n.text(messages.saveAs)}><AttachmentAction aria-label={`${i18n.text(messages.saveAs)}: ${name}`}
        aria-busy={saving || undefined} onClick={() => { if (!saving) void save(); }}>{showSaving ? <Spinner /> : <Download />}</AttachmentAction></TooltipHint></AttachmentActions>
    </Attachment>
    {dialog}
  </>;
}

/** Attachments keep their order within the thumbnail group and the compact file rows. */
export function MessageAttachments({ parts, content, align = "start", className, ...props }: Omit<ComponentProps<"div">, "content"> & {
  parts: readonly InputFile[]; content: ContentReader; align?: "start" | "end";
}) {
  if (!parts.length) return null;
  const images = parts.filter(inlineImage), files = parts.filter(part => !inlineImage(part));
  return <div data-slot="message-attachments" className={cn(styles.messageAttachments, align === "end" && styles.messageAttachmentsEnd, className)} {...props}>
    {images.length > 0 && <div className={cn(styles.imageTiles, align === "end" && styles.imageTilesEnd)}>
      {images.map((part, index) => <ImageTile key={partKey(part, index)} part={part} content={content} single={images.length === 1} />)}
    </div>}
    {files.map((part, index) => <FilePreview key={partKey(part, index)} part={part} content={content} compact />)}
  </div>;
}

function ImageTile({ part, content, single }: { part: ModelFilePart; content: ContentReader; single: boolean }) {
  const i18n = useI18n();
  const [loaded, setLoaded] = useState(false);
  const { name, saving, save, label, openPreview, dialog } = useAttachment(part, content);
  const preview = useThumbnail(content, part.file);
  return <div className={cn(styles.imageTile,
    single ? (preview.value && loaded ? styles.imageTileSingleLoaded : styles.imageTileSinglePending) : styles.imageTileSquare)}>
    <TooltipHint content={preview.error ? i18n.text(preview.error) : name}><button type="button" aria-label={label} onClick={openPreview}
      className={styles.imageTileTrigger}>
      {preview.value ? <img src={preview.value} alt={name} onLoad={() => setLoaded(true)} onError={preview.fail}
        className={cn(styles.imageTileImg,
          single ? styles.imageTileImgSingle : styles.imageTileImgGrid, loaded ? styles.imageTileImgVisible : styles.imageTileImgHidden)} />
        : preview.error ? <ImageOff size={20} aria-label={i18n.text(preview.error)} />
        : <span className={cn(styles.imageTilePlaceholder, styles.pulse)} aria-hidden="true" />}
    </button></TooltipHint>
    <StatefulIconButton type="button" variant="secondary" size="icon-xs" label={`${i18n.text(messages.saveAs)}: ${name}`} tooltip={i18n.text(messages.saveAs)}
      busy={saving} onClick={() => void save()}
      className={cn(styles.imageTileSave, saving && styles.imageTileSaveVisible)}>
      <Download />
    </StatefulIconButton>
    {dialog}
  </div>;
}

export function ScreenshotPreview({ content, image, name, imageClassName, placeholderClassName, unavailable = messages.unavailable }: {
  content: ContentReader; image: ContentRef; name: string; imageClassName: string; placeholderClassName: string; unavailable?: UiText;
}) {
  const i18n = useI18n();
  const preview = useThumbnail(content, image);
  // Screenshot records identify immutable bytes; only the file signature determines the download format.
  const id = image["$asterism.content"];
  const format = usePreview(useCallback(async () =>
    imageMediaType(await content.read({ "$asterism.content": id }, { length: 12 })), [content, id]));
  return <div className={styles.screenshot}>
    {preview.value ? <img src={preview.value} alt={name} className={imageClassName} onError={preview.fail} />
      : <EmptyState className={placeholderClassName} icon={preview.error ? <ImageOff /> : <StatusIcon tone="progress" />}
          label={i18n.text(preview.error === messages.unavailable ? unavailable : preview.error ?? commonMessages.loading)} />}
    {format.value && <ScreenshotTrigger content={content} image={image} mediaType={format.value} name={name} />}
  </div>;
}

function ScreenshotTrigger({ content, image, mediaType, name }: {
  content: ContentReader; image: ContentRef; mediaType: string; name: string;
}) {
  const { label, openPreview, dialog } = useAttachment({
    kind: "file", file: image, mediaType, filename: `${name}.${mediaType.slice(6)}`,
  }, content);
  return <><AttachmentTrigger aria-label={label} onClick={openPreview} />{dialog}</>;
}

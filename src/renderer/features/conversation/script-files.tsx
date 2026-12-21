import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, File as FileIcon, FileArchive, FileAudio, FileText, FileVideo, Image as ImageIcon } from "lucide-react";
import { previewsAsImage, type ModelFilePart, type UiText } from "@asterism-app/sdk/contracts";
import { useRendererApplication, useRendererObject, type ContentReader } from "@asterism-app/sdk/renderer";
import { formatFileSize } from "@asterism-app/ui/format-file-size";
import { commonMessages } from "@asterism-app/ui/messages/common";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@asterism-app/ui/ui/attachment";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { useDelayedBusy } from "@asterism-app/ui/async-control";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@asterism-app/ui/ui/dialog";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { scriptFileAnchor } from "@asterism-app/runtime/tools/core";
import { toolsMessages as messages } from "../../messages/tools";
import { useI18n } from "../../shared/i18n";

function useFileThumbnail(content: ContentReader, key: string | null) {
  const { files } = useRendererApplication();
  const [thumbnail, setThumbnail] = useState<{ url?: string; failed?: boolean }>({});
  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    setThumbnail({});
    void files.thumbnail(content, { "$asterism.content": key }, signal).then(blob => {
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      setThumbnail({ url });
    }).catch(() => { if (!signal.aborted) setThumbnail({ failed: true }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [files, content, key]);
  return key === null ? undefined : { ...thumbnail, fail: () => setThumbnail({ failed: true }) };
}

function ScriptImagePreview({ part, content, label }: { part: ModelFilePart; content: ContentReader; label: string }) {
  const i18n = useI18n();
  const { files } = useRendererApplication();
  const key = part.file["$asterism.content"];
  const [preview, setPreview] = useState<{ url: string; fail(): void } | { error: UiText } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setPreview(null);
    void files.preview({ content, ref: { "$asterism.content": key } }, part.mediaType, signal).then(({ url }) => {
      if (!signal.aborted) setPreview({ url, fail() {
        controller.abort();
        setPreview({ error: messages.toolScriptFileUnavailable });
      } });
    }).catch(error => {
      if (!signal.aborted) setPreview({ error: error?.code === "preview_too_large"
        ? messages.toolScriptFileTooLarge : messages.toolScriptFileUnavailable });
    });
    return () => controller.abort();
  }, [files, content, key, part.mediaType]);
  if (!preview) return <Spinner className="justify-self-center" role="status" aria-label={i18n.text(commonMessages.loading)} />;
  if ("error" in preview) return <Alert variant="destructive"><AlertDescription>{i18n.text(preview.error)}</AlertDescription></Alert>;
  return <img src={preview.url} alt={label} className="max-h-[75vh] w-full object-contain"
    onError={preview.fail} />;
}

function useSaveFile(name: string, open: () => AsyncIterable<Uint8Array>) {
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
      if (await application.files.save(name, source()) && !signal.aborted) toast.success(i18n.formatMessage(messages.toolScriptFileSaved, { name }));
    } catch (error) {
      if (!signal.aborted) toast.error(error instanceof Error ? error.message : i18n.text(messages.toolScriptFileSaveFailed));
    } finally { if (!signal.aborted) setSaving(false); }
  };
  return { saving, save };
}

function FileTypeIcon({ mediaType }: { mediaType: string }) {
  const Icon = mediaType.startsWith("image/") ? ImageIcon : mediaType.startsWith("audio/") ? FileAudio : mediaType.startsWith("video/") ? FileVideo
    : /zip|compressed|tar|gzip|7z|rar/u.test(mediaType) ? FileArchive : mediaType.startsWith("text/") || /pdf|json|xml|document|markdown/u.test(mediaType) ? FileText : FileIcon;
  return <Icon />;
}

function ScriptFileItem({ part, index, content }: { part: ModelFilePart; index: number; content: ContentReader }) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const anchor = scriptFileAnchor(index);
  const downloadName = part.filename ?? `file-${index + 1}`;
  const label = part.filename ? `${anchor} · ${part.filename}` : anchor;
  const details = [part.mediaType, part.size === undefined ? undefined : formatFileSize(i18n, part.size)].filter(Boolean).join(" · ");
  const canPreview = previewsAsImage(part.mediaType);
  const thumbnail = useFileThumbnail(content, canPreview ? part.file["$asterism.content"] : null);
  const { saving, save } = useSaveFile(downloadName, () => content.open(part.file));
  const showSaving = useDelayedBusy(saving);
  const loading = thumbnail && !thumbnail.url && !thumbnail.failed;
  return <>
    <Attachment state={loading ? "processing" : "done"} orientation={canPreview ? "vertical" : "horizontal"} className="max-w-64">
      <AttachmentMedia variant={thumbnail?.url ? "image" : "icon"}>
        {thumbnail?.url ? <img src={thumbnail.url} alt={label} onError={thumbnail.fail} />
          : loading ? <Spinner /> : <FileTypeIcon mediaType={part.mediaType} />}
      </AttachmentMedia>
      <AttachmentContent>
        <TooltipHint content={canPreview ? undefined : label}>
          <AttachmentTitle>
            <span className="font-mono">{anchor}</span>
            {part.filename && <> · {part.filename}</>}
          </AttachmentTitle>
        </TooltipHint>
        <TooltipHint content={canPreview ? undefined : details}>
          <AttachmentDescription>{details}</AttachmentDescription>
        </TooltipHint>
      </AttachmentContent>
      {canPreview && <Tooltip>
        <TooltipTrigger asChild>
          <AttachmentTrigger aria-label={i18n.text(messages.toolScriptFilePreview)} onClick={() => setOpen(true)} />
        </TooltipTrigger>
        <TooltipContent className="whitespace-pre-wrap wrap-anywhere">
          <p>{label}</p><p>{details}</p>
        </TooltipContent>
      </Tooltip>}
      <AttachmentActions>
        <TooltipHint content={i18n.text(messages.toolScriptFileSaveAs)}>
          <AttachmentAction aria-label={i18n.text(messages.toolScriptFileSaveAs)} aria-busy={saving || undefined} onClick={() => { if (!saving) void save(); }}>
            {showSaving ? <Spinner /> : <Download />}
          </AttachmentAction>
        </TooltipHint>
      </AttachmentActions>
    </Attachment>
    {canPreview && <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="preview">
        <DialogHeader>
          <DialogTitle className="break-all">{label}</DialogTitle>
          <DialogDescription>{details}</DialogDescription>
        </DialogHeader>
        <ScriptImagePreview part={part} content={content} label={label} />
        <div className="flex justify-end">
          <StatefulButton variant="outline" busy={saving} onClick={() => void save()}>
            <Download data-icon="inline-start" />
            {i18n.text(messages.toolScriptFileSaveAs)}
          </StatefulButton>
        </div>
      </DialogContent>
    </Dialog>}
  </>;
}

/** Ordered list of files attached to the script outcome, matching [file:1], [file:2], ... anchors in logs and return value. */
export function ScriptFiles({ files }: { files: readonly ModelFilePart[] }) {
  const object = useRendererObject();
  if (!files.length) return null;
  return <div className="flex flex-wrap items-start gap-2">
    {files.map((part, index) => <ScriptFileItem key={`${part.file["$asterism.content"]}:${index}`} part={part} index={index} content={object.content} />)}
  </div>;
}

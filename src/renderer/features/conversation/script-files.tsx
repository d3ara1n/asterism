import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, File as FileIcon, FileArchive, FileAudio, FileText, FileVideo, Image as ImageIcon } from "lucide-react";
import { previewsAsImage, type ModelFilePart } from "@asterism-app/sdk/contracts";
import { useRendererApplication, useRendererObject, type ContentReader } from "@asterism-app/sdk/renderer";
import { formatFileSize } from "@asterism-app/ui/format-file-size";
import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@asterism-app/ui/ui/attachment";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { useDelayedBusy } from "@asterism-app/ui/async-control";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@asterism-app/ui/ui/dialog";
import { Spinner } from "@asterism-app/ui/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@asterism-app/ui/ui/tooltip";
import { scriptFileAnchor } from "../../../tools/core";
import { toolsMessages as messages } from "../../messages/tools";
import { useI18n } from "../../shared/i18n";

function useFileImage(part: ModelFilePart, content: ContentReader) {
  const enabled = previewsAsImage(part.mediaType);
  const key = enabled ? part.file["$asterism.content"] : null;
  const [preview, setPreview] = useState<{ url?: string; failed?: boolean }>({});
  const contentRef = useRef(content);
  contentRef.current = content;
  useEffect(() => {
    setPreview({});
    if (key === null) return;
    let active = true, url: string | undefined;
    const iterator = contentRef.current.open({ "$asterism.content": key })[Symbol.asyncIterator]();
    void (async () => {
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      for (let next = await iterator.next(); !next.done; next = await iterator.next()) {
        if (!active) return;
        chunks.push(Uint8Array.from(next.value));
      }
      if (!active) return;
      url = URL.createObjectURL(new Blob(chunks, { type: part.mediaType }));
      setPreview({ url });
    })().catch(() => { if (active) setPreview({ failed: true }); });
    return () => { active = false; void iterator.return?.(); if (url) URL.revokeObjectURL(url); };
  }, [key, part.mediaType]);
  return enabled ? { ...preview, fail: () => setPreview({ failed: true }) } : undefined;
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
  const preview = useFileImage(part, content);
  const { saving, save } = useSaveFile(downloadName, () => content.open(part.file));
  const showSaving = useDelayedBusy(saving);
  const failure = preview?.failed ? i18n.text(messages.toolScriptFileUnavailable) : null;
  const canPreview = !!preview?.url;
  return <>
    <Attachment state={failure ? "error" : preview && !preview.url ? "processing" : "done"} orientation={preview ? "vertical" : "horizontal"} className="max-w-64">
      <AttachmentMedia variant={preview?.url ? "image" : "icon"}>
        {preview?.url ? <img src={preview.url} alt={label} onError={preview.fail} />
          : preview && !preview.failed ? <Spinner /> : <FileTypeIcon mediaType={part.mediaType} />}
      </AttachmentMedia>
      <AttachmentContent>
        <TooltipHint content={canPreview ? undefined : label}>
          <AttachmentTitle>
            <span className="font-mono">{anchor}</span>
            {part.filename && <> · {part.filename}</>}
          </AttachmentTitle>
        </TooltipHint>
        <TooltipHint content={canPreview ? undefined : failure ?? details}>
          <AttachmentDescription>{failure ?? details}</AttachmentDescription>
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
    {preview?.url && <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-[min(90vw,80rem)] sm:max-w-[min(90vw,80rem)]">
        <DialogHeader>
          <DialogTitle className="break-all">{label}</DialogTitle>
          <DialogDescription>{details}</DialogDescription>
        </DialogHeader>
        <img src={preview.url} alt={label} className="max-h-[75vh] w-full object-contain" onError={preview.fail} />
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

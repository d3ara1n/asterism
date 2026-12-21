import { useCallback, useEffect, useState } from "react";
import { FileWarning } from "lucide-react";
import type { ContentRef, UiText } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererApplication, type ContentReader } from "@asterism-app/sdk/renderer";
import { commonMessages, EmptyState, StatusIcon, useDelayedBusy } from "@asterism-app/sdk/ui";
import { mediaMessages as messages } from "../messages/media";

export const previewLabels = {
  image: messages.preview, audio: messages.audioPreview, video: messages.videoPreview, pdf: messages.pdfPreview,
};

function previewError(error: unknown): UiText {
  if (error instanceof Error && "code" in error) {
    if (error.code === "preview_too_large") return messages.previewTooLarge;
    if (error.code === "preview_password") return messages.pdfPasswordRequired;
  }
  return messages.unavailable;
}

type Request<T> = (signal: AbortSignal) => Promise<T>;
interface Preview<T> { value?: T; error?: UiText; fail?(): void }

/** The request identity owns the result for its full display lifetime, not just until it resolves. */
export function usePreview<T>(request: Request<T> | null): Preview<T> {
  const [result, setResult] = useState<Preview<T> & { request: Request<T> }>();
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    const fail = (error?: unknown) => {
      if (signal.aborted) return;
      controller.abort();
      setResult({ request, error: previewError(error) });
    };
    void (async () => {
      try {
        const value = await request(signal);
        if (!signal.aborted) setResult({ request, value, fail });
      } catch (error) { fail(error); }
    })();
    return () => controller.abort();
  }, [request]);
  return result && result.request === request ? result : {};
}

/** Only derived images (thumbnails and rendered pages) need renderer-owned URLs. */
export function previewBlobUrl(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
  return url;
}

export function useThumbnail(content: ContentReader, ref?: ContentRef) {
  const { files } = useRendererApplication();
  const id = ref?.["$asterism.content"];
  const load = useCallback(async (signal: AbortSignal) => {
    const blob = await files.thumbnail(content, { "$asterism.content": id! }, signal);
    return previewBlobUrl(blob, signal);
  }, [files, content, id]);
  return usePreview(id ? load : null);
}

export function PreviewStatus({ error }: { error?: UiText }) {
  const i18n = useI18n();
  const loading = useDelayedBusy(!error, { busyDelay: 500, busyMinDuration: 0 });
  if (error) return <EmptyState icon={<FileWarning />} label={i18n.text(error)} />;
  return loading ? <EmptyState icon={<StatusIcon tone="progress" />} label={i18n.text(commonMessages.loading)} /> : null;
}

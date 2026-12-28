import { lazy, Suspense, useCallback, useState, type ReactNode } from "react";
import { inputFileName } from "@asterism-app/builtin-api/contracts";
import { IslandPanel, useRendererApplication, type ContentReader, type PreviewSource } from "@asterism-app/sdk/renderer";
import type { InputFile, PreviewKind } from "./preview-kind";
import { PreviewStatus, usePreview } from "./preview";
import PdfPreview from "./pdf-preview";
import styles from "./shared.module.css";

const ImageViewer = lazy(() => import("./ImageViewer"));

function Player({ kind, name, url, onError }: {
  kind: "audio" | "video"; name: string; url: string; onError?(): void;
}) {
  const Media = kind;
  const attach = useCallback((player: HTMLMediaElement | null) => {
    if (!player) return;
    // Metadata preload is a hint. Keep Play available even if loading requires user input.
    player.src = url;
    return () => {
      player.pause();
      player.removeAttribute("src");
      player.load();
    };
  }, [url]);
  return <Media ref={attach} controls preload="metadata" aria-label={name} onError={onError} className={styles.player} />;
}

/** Mounted only by an explicit open. A dialog or island keeps the same source while its opener rerenders. */
export function AttachmentPreview({ part, content, kind, island = false, actions }: {
  part: InputFile; content: ContentReader; kind: PreviewKind; island?: boolean; actions?: ReactNode;
}) {
  const { files } = useRendererApplication();
  const [source] = useState<PreviewSource>(() => part.kind === "file"
    ? { content, ref: part.file } : { file: part.ref });
  const name = inputFileName(part);
  const mediaType = part.mediaType;
  const load = useCallback((signal: AbortSignal) => files.preview(source, mediaType!, signal), [files, source, mediaType]);
  const { value, error, fail } = usePreview(kind === "pdf" ? null : load);
  const panel = (body: ReactNode) => island
    ? <IslandPanel title={name} action={actions} description={part.filename ? mediaType : undefined} layout="fill">{body}</IslandPanel>
    : body;
  if (kind === "pdf") return panel(<PdfPreview source={source} />);
  if (!value) return panel(<PreviewStatus error={error} />);
  if (kind === "image") {
    return island ? <Suspense fallback={panel(<PreviewStatus />)}>
      <ImageViewer title={name} actions={actions} mediaType={mediaType!} src={value.url} onError={fail} />
    </Suspense> : <img src={value.url} alt={name} className={styles.previewImage} onError={fail} />;
  }
  return panel(<Player kind={kind} name={name} url={value.url} onError={fail} />);
}

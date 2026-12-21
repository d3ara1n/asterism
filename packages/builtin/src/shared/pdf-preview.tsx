import { IconButton, cn } from "@asterism-app/sdk/ui";
import { useCallback, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MoveHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import { useI18n, useRendererApplication, type PreviewSource } from "@asterism-app/sdk/renderer";
import { mediaMessages as messages } from "../messages/media";
import { previewBlobUrl, PreviewStatus, usePreview } from "./preview";
import styles from "./shared.module.css";

/** The document stays open across page changes. Each page has its own cancellation scope and image URL. */
export default function PdfPreview({ source }: { source: PreviewSource }) {
  const i18n = useI18n();
  const { files } = useRendererApplication();
  const [page, setPage] = useState(1), [pages, setPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const viewport = useRef<HTMLDivElement>(null);
  const { value: document, error } = usePreview(useCallback((signal: AbortSignal) => files.pdf(source, signal), [files, source]));
  const loadPage = useCallback(async (signal: AbortSignal) => {
    const result = await document!.page(page, signal);
    const url = previewBlobUrl(result.image, signal);
    setPages(result.pages);
    return url;
  }, [document, page]);
  const image = usePreview(document ? loadPage : null);
  const changePage = (next: number) => {
    setPage(next);
    viewport.current?.scrollTo(0, 0);
  };
  const counter = pages ? i18n.formatMessage(messages.pdfPages, { page, pages }) : "—";
  if (!document) return <PreviewStatus error={error} />;
  return <div className={styles.pdfRoot}>
    <div className={styles.pdfToolbar}>
      <div className={styles.pdfToolbarGroup}>
        <IconButton variant="ghost" size="icon-sm" label={i18n.text(messages.pdfPreviousPage)}
          disabled={page <= 1} onClick={() => changePage(page - 1)}><ChevronLeft /></IconButton>
        <span className={styles.pdfPageCounter} aria-live="polite">{counter}</span>
        <IconButton variant="ghost" size="icon-sm" label={i18n.text(messages.pdfNextPage)}
          disabled={page >= pages} onClick={() => changePage(page + 1)}><ChevronRight /></IconButton>
      </div>
      <div className={styles.pdfToolbarGroup}>
        <IconButton variant="ghost" size="icon-sm" label={i18n.text(messages.pdfZoomOut)}
          disabled={!image.value || zoom <= 0.25} onClick={() => setZoom(zoom - 0.25)}><ZoomOut /></IconButton>
        <span className={styles.pdfZoomCounter}>{i18n.formatNumber(zoom, { style: "percent" })}</span>
        <IconButton variant="ghost" size="icon-sm" label={i18n.text(messages.pdfZoomIn)}
          disabled={!image.value || zoom >= 4} onClick={() => setZoom(zoom + 0.25)}><ZoomIn /></IconButton>
        <IconButton variant="ghost" size="icon-sm" label={i18n.text(messages.pdfFitWidth)}
          disabled={!image.value} onClick={() => setZoom(1)}><MoveHorizontal /></IconButton>
      </div>
    </div>
    <div ref={viewport} className={cn("surface-tint", styles.pdfViewport)} tabIndex={0}>
      {image.value ? <img className={styles.pdfPage} style={{ width: `${zoom * 100}%` }} src={image.value} alt={counter} onError={image.fail} />
        : <PreviewStatus error={image.error} />}
    </div>
  </div>;
}

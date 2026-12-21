import { useEffect, useRef, useState, type ReactNode } from "react";
import { IslandPanel, useI18n } from "@asterism-app/sdk/renderer";
import { Maximize, Minus, Plus } from "lucide-react";
import { Button, IconButton, Alert, AlertDescription, Spinner, commonMessages, cn } from "@asterism-app/sdk/ui";
import { editorMessages as messages } from "../messages/editor";
import styles from "./image-viewer.module.css";

/** The caller supplies the image URL; the viewer manages sizing and zoom. */
export default function ImageViewer({ title, mediaType, src, source, actions, onError }: {
  title: string; mediaType: string; src: string; source?: ReactNode; actions?: ReactNode; onError?(): void;
}) {
  const i18n = useI18n();
  const viewport = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setArea({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);
  const fit = dimensions.width && dimensions.height
    ? Math.min(1, area.width / dimensions.width, area.height / dimensions.height) : 1;
  const scale = zoom ?? fit;
  return <IslandPanel title={title} source={source} layout="fill" action={<>
    <IconButton label={i18n.text(commonMessages.zoomOut)} disabled={scale <= 0.1} onClick={() => setZoom(Math.max(0.1, scale / 1.25))}><Minus /></IconButton>
    <Button size="sm" variant="ghost" aria-label={i18n.text(messages.actualSize)} onClick={() => setZoom(1)}>{Math.round(scale * 100)}%</Button>
    <IconButton label={i18n.text(commonMessages.zoomIn)} disabled={scale >= 8} onClick={() => setZoom(Math.min(8, scale * 1.25))}><Plus /></IconButton>
    <IconButton label={i18n.text(messages.fitImage)} onClick={() => setZoom(null)}><Maximize /></IconButton>
    {actions}
  </>}>
    {failed && <Alert variant="destructive"><AlertDescription>{i18n.text(messages.imageFailed)}</AlertDescription></Alert>}
    <div ref={viewport} className={styles.imageViewport}>
      <div className={styles.imageStage}>
        {!dimensions.width && !failed && <span role="status" aria-label={i18n.text(commonMessages.loading)}><Spinner /></span>}
        <img src={src} alt={title} draggable={false}
          style={{ width: dimensions.width ? dimensions.width * scale : undefined, maxWidth: "none", visibility: dimensions.width ? "visible" : "hidden" }}
          onLoad={event => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          onError={() => { setFailed(true); onError?.(); }} />
      </div>
    </div>
    <footer className={cn("type-caption", styles.imageFooter)}>
      {dimensions.width > 0 && `${dimensions.width} × ${dimensions.height} · `}{mediaType}
    </footer>
  </IslandPanel>;
}

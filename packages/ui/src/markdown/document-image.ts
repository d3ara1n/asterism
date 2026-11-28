import { useContext, useEffect, useState } from "react";
import { MarkdownDocumentContext, MarkdownDocumentImagesContext } from "./presentation";

export type DocumentImage = { status: "pending" } | { status: "ready"; src: string } | { status: "failed" };

/**
 * Document presentation shows remote images only as embedded data from its image loader, so capture never fetches the network.
 * Returns null outside document presentation. A source is ready only after it decodes, so capture never meets a broken image.
 */
export function useDocumentImage(url: string | null): DocumentImage | null {
  const documentMode = useContext(MarkdownDocumentContext);
  const images = useContext(MarkdownDocumentImagesContext);
  const [loaded, setLoaded] = useState<{ url: string; image: DocumentImage } | null>(null);
  const source = documentMode && images && url ? url : null;
  useEffect(() => {
    if (!source || !images) return;
    let active = true;
    images.load(source).then(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      if (active) setLoaded({ url: source, image: { status: "ready", src } });
    }).catch(() => { if (active) setLoaded({ url: source, image: { status: "failed" } }); });
    return () => { active = false; };
  }, [images, source]);
  if (!documentMode) return null;
  if (!source) return { status: "failed" };
  return loaded?.url === source ? loaded.image : { status: "pending" };
}

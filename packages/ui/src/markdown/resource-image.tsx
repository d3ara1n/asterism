import { useContext, useEffect, useState } from "react";
import type { ResourceUrl } from "@asterism-app/sdk/contracts";
import { useI18n, useRendererResource, useRendererResourceNavigation } from "@asterism-app/sdk/renderer";
import { markdownMessages } from "../messages/markdown";
import { TooltipHint } from "../tooltip-hint";
import { MarkdownLink } from "./link";
import { MarkdownDocumentContext, MarkdownStandaloneContext, MarkdownStreamingContext } from "./presentation";

interface Props { href: string; address: ResourceUrl; alt: string; title?: string }

export function ResourceImage(props: Props) {
  const document = useContext(MarkdownDocumentContext);
  const standalone = useContext(MarkdownStandaloneContext);
  const streaming = useContext(MarkdownStreamingContext);
  if (document || standalone || streaming) return <span>{props.alt}</span>;
  return <LocationImage {...props} />;
}

function LocationImage({ href, address: { resourceId: id, location, fragment }, alt, title }: Props) {
  const i18n = useI18n();
  const { sessionId } = useRendererResource().ref;
  const navigation = useRendererResourceNavigation();
  const [src, setSrc] = useState<string | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    setSrc(undefined);
    void navigation.thumbnail({ sessionId, id }, location, signal).then(blob => {
      if (signal.aborted) return;
      if (blob) url = URL.createObjectURL(blob);
      setSrc(url ?? null);
    }).catch(() => { if (!signal.aborted) setSrc(null); });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [navigation, sessionId, id, location]);
  if (src === undefined) return <span data-render-pending="" className="surface-tint my-2 block h-16 rounded-md" />;
  if (!src) return <MarkdownLink href={href}>{i18n.text(markdownMessages.markdownImageFailed)}{alt ? ` · ${alt}` : ""}</MarkdownLink>;
  return <TooltipHint content={title}><button type="button" className="my-2 block max-w-full cursor-zoom-in rounded-md"
    aria-label={alt || i18n.text(markdownMessages.markdownImage)}
    onClick={event => void navigation.open({ sessionId, id }, location, { fragment, origin: event.currentTarget })}>
    <img src={src} alt={alt} decoding="async" className="block h-auto max-w-full rounded-md" onError={() => setSrc(null)} />
  </button></TooltipHint>;
}

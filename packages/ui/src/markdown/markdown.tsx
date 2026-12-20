import { MarkdownDocument, type MarkdownDocumentProps } from "@comark/react";
import type { MarkdownDocument as ParsedMarkdown, NodeTransform } from "comark";
import { fade } from "comark/effects";
import { criticCss } from "comark-ui/react";
import { useI18n, useRendererViewState } from "@asterism-app/sdk/renderer";
import { useReducedMotion } from "./reduced-motion";
import { memo, Suspense, use, useContext, useDeferredValue, useId, useMemo, useState, type ComponentProps } from "react";

import { TooltipHint } from "../tooltip-hint";
import { externalWebUrl } from "../links";
import { markdownMessages } from "../messages/markdown";
import { BlockFrame, CustomFence, frameCode, FramedCode } from "./code";
import { MarkdownLink } from "./link";
import { blockComponents, createMessageParser } from "./options";
import { scopedAnchors } from "./anchors";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext, MarkdownDocumentImagesContext, MarkdownStreamingContext } from "./presentation";
import { useDocumentImage } from "./document-image";

export type { MarkdownCodeBlockProps, MarkdownCodeBlockRenderer, MarkdownCodeBlocks, MarkdownDocumentImages } from "./presentation";
/** Supplies embedded remote images to document presentation below it; without a provider, documents show no remote images. */
export const MarkdownDocumentImagesProvider = MarkdownDocumentImagesContext.Provider;
/** Supplies custom fenced code block renderers (keyed by lowercase language) below it, bypassing the default code shell. */
export const MarkdownCodeBlocksProvider = MarkdownCodeBlocksContext.Provider;

// pace() clips unrevealed cells from the active row, causing background flicker and table reflow.
const effects = [fade({ animation: "blur", unit: "word", duration: 180 })];

// Diagrams are self-contained; links and remote images go through the Markdown components.
const diagramOptions = { links: false, images: false };
const documentDiagramOptions = { ...diagramOptions, zoom: false };

const components: MarkdownDocumentProps["components"] = {
  ...blockComponents,
  CustomFence,
  FramedCode,
  pele: function Diagram({ content }: { content: string }) {
    const document = useContext(MarkdownDocumentContext);
    return <BlockFrame label="mermaid">
      <blockComponents.pele content={content} options={document ? documentDiagramOptions : diagramOptions} />
    </BlockFrame>;
  },
  FootnoteLabel: ({ id }: { id: string }) => <h2 id={id} className="sr-only">{useI18n().text(markdownMessages.markdownFootnotes)}</h2>,
  a: MarkdownLink,
  img: ({ src, alt, title }: ComponentProps<"img">) => {
    const url = typeof src === "string" ? externalWebUrl(src) : null;
    return url ? <MarkdownImage key={url} src={url} alt={alt ?? ""} title={title} /> : <span>{alt}</span>;
  },
  table: (props: ComponentProps<"table">) => <div className="markdown-table"><table {...props} /></div>,
};

interface StaticFrame {
  source: string;
  languages: string;
  streaming: false;
  result: Promise<ParsedMarkdown>;
}

/** A virtual item can contain several Markdown bodies. Reuse their settled promises
 * on remount without retaining document trees for the lifetime of the conversation. */
function useMarkdownFrame(source: string, streaming: boolean) {
  const customBlocks = useContext(MarkdownCodeBlocksContext);
  const languages = useMemo(() => Object.keys(customBlocks ?? {}), [customBlocks]);
  const parse = useMemo(() => createMessageParser(languages), [languages]);
  const [frames] = useRendererViewState("asterism.host/markdown", () => new Set<WeakRef<StaticFrame>>());
  const frame = useMemo(() => {
    if (streaming) return { result: parse(source, { streaming: true }), streaming: true };
    const key = JSON.stringify(languages);
    for (const ref of frames) {
      const saved = ref.deref();
      if (!saved) frames.delete(ref);
      else if (saved.source === source && saved.languages === key) return saved;
    }
    const settled: StaticFrame = { source, languages: key, result: parse(source), streaming: false };
    frames.add(new WeakRef(settled));
    return settled;
  }, [frames, languages, parse, source, streaming]);
  // Keep the visible tree and its streaming status together until the final parse is ready.
  return useDeferredValue(frame);
}

export const Markdown = memo(function Markdown({ children, streaming = false, document = false }: { children: string; streaming?: boolean; document?: boolean }) {
  const id = useId();
  const i18n = useI18n();
  const footnoteBackLabel = i18n.text(markdownMessages.markdownFootnoteBack);
  const frame = useMarkdownFrame(children, streaming);
  const transformNode = useMemo(() => [frameCode, scopedAnchors(`markdown-${id}-`, footnoteBackLabel)], [id, footnoteBackLabel]);
  const reducedMotion = useReducedMotion();
  return <MarkdownDocumentContext value={document}>
    <style href="comark-critic" precedence="comark">{criticCss}</style>
    <Suspense fallback={<div data-render-pending="" data-markdown-pending="" />}>
      <MarkdownFrame {...frame} transformNode={transformNode} animate={!document && !reducedMotion} />
    </Suspense>
  </MarkdownDocumentContext>;
});

function MarkdownFrame({ result, streaming, transformNode, animate }: {
  result: Promise<ParsedMarkdown>; streaming: boolean; transformNode: NodeTransform[]; animate: boolean;
}) {
  const value = use(result);
  const document = useContext(MarkdownDocumentContext);
  return <MarkdownStreamingContext value={streaming}>
    <MarkdownDocument data-markdown-root data-markdown-document={document || undefined}
      className="markdown-content type-body min-w-0 break-words [overflow-wrap:anywhere]"
      value={value} components={components} transformNode={transformNode} streaming={streaming} effects={animate ? effects : undefined} />
  </MarkdownStreamingContext>;
}

function MarkdownImage({ src, alt, title }: { src: string; alt: string; title?: string }) {
  const i18n = useI18n();
  const [failed, setFailed] = useState(false);
  const embedded = useDocumentImage(src);
  const source = embedded ? embedded.status === "ready" ? embedded.src : null : src;
  return <TooltipHint content={title}><a href={src} target="_blank" rel="noopener noreferrer" aria-label={alt || i18n.text(markdownMessages.markdownImage)}>
    {failed || embedded?.status === "failed"
      ? <span>{i18n.text(markdownMessages.markdownImageFailed)}{alt ? ` · ${alt}` : ""}</span>
      : source === null ? <span data-render-pending="" className="surface-tint my-2 block h-16 rounded-md" />
      : <img src={source} alt={alt} loading={embedded ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer"
        className="my-2 block h-auto max-w-full rounded-md" onError={() => setFailed(true)} />}
  </a></TooltipHint>;
}

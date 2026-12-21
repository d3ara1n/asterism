import { MarkdownDocument, type MarkdownDocumentProps } from "@comark/react";
import type { MarkdownDocument as ParsedMarkdown, NodeTransform } from "comark";
import { fade } from "comark/effects";
import { criticCss } from "comark-ui/react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { useReducedMotion } from "./reduced-motion";
import { memo, Suspense, use, useContext, useDeferredValue, useEffect, useId, useMemo, useReducer, useState, type ComponentProps } from "react";

import { TooltipHint } from "../tooltip-hint";
import { externalWebUrl } from "../links";
import { markdownMessages } from "../messages/markdown";
import { CustomFence, frameCode, FramedCode, Tabs } from "./code";
import { Chart, fileControls, FileViewButton, Pre } from "./controls";
import { Diagram } from "./diagram";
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

const components: MarkdownDocumentProps["components"] = {
  ...blockComponents,
  Pre,
  Chart,
  FileViewButton,
  CustomFence,
  FramedCode,
  Tabs,
  pele: Diagram,
  FootnoteLabel: ({ id }: { id: string }) => <h2 id={id} className="sr-only">{useI18n().text(markdownMessages.markdownFootnotes)}</h2>,
  a: MarkdownLink,
  img: ({ src, alt, title }: ComponentProps<"img">) => {
    const url = typeof src === "string" ? externalWebUrl(src) : null;
    return url ? <MarkdownImage key={url} src={url} alt={alt ?? ""} title={title} /> : <span>{alt}</span>;
  },
  table: (props: ComponentProps<"table">) => <div className="markdown-table"><table {...props} /></div>,
};

function useMarkdownFrame(source: string, streaming: boolean) {
  const customBlocks = useContext(MarkdownCodeBlocksContext);
  const parse = useMemo(() => createMessageParser(Object.keys(customBlocks ?? {})), [customBlocks]);
  const frame = useMemo(() => ({ result: parse(source, { streaming }), streaming }), [parse, source, streaming]);
  // Keep the visible tree and its streaming status together until the final parse is ready.
  const deferred = useDeferredValue(frame);
  // Like Comark's MarkdownClient, request a normal update rather than wait for a throttled Suspense retry.
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    let active = true;
    const settle = () => {
      if (active) rerender();
    };
    deferred.result.then(settle, settle);
    return () => { active = false; };
  }, [deferred.result]);
  return deferred;
}

// Comark blocks append their styles to the document head; React hoists precedence styles before the host stylesheet instead.
function addCriticStyles() {
  if (document.querySelector("style[data-comark-critic]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-comark-critic", "");
  style.textContent = criticCss;
  document.head.append(style);
}

export const Markdown = memo(function Markdown({ children, streaming = false, document = false }: { children: string; streaming?: boolean; document?: boolean }) {
  const id = useId();
  const i18n = useI18n();
  const footnoteBackLabel = i18n.text(markdownMessages.markdownFootnoteBack);
  const frame = useMarkdownFrame(children, streaming);
  const viewLabel = i18n.text(markdownMessages.fileView);
  const transformNode = useMemo(() => [frameCode, fileControls(viewLabel), scopedAnchors(`markdown-${id}-`, footnoteBackLabel)],
    [id, viewLabel, footnoteBackLabel]);
  const reducedMotion = useReducedMotion();
  useEffect(addCriticStyles, []);
  return <MarkdownDocumentContext value={document}>
    <Suspense fallback={<div data-render-pending="markdown" />}>
      <MarkdownFrame {...frame} transformNode={transformNode} animate={!document && !reducedMotion} />
    </Suspense>
  </MarkdownDocumentContext>;
});

function MarkdownFrame({ result, streaming, transformNode, animate }: {
  result: Promise<ParsedMarkdown>; streaming: boolean; transformNode: NodeTransform[]; animate: boolean;
}) {
  const value = use(result);
  const document = useContext(MarkdownDocumentContext);
  // Comark selects its stream renderer by the presence of effects. Keep that
  // renderer through the final frame without mounting it for static history.
  const [streamed, setStreamed] = useState(streaming);
  if (streaming && !streamed) setStreamed(true);
  return <MarkdownStreamingContext value={streaming}>
    <MarkdownDocument data-markdown-root data-markdown-document={document || undefined}
      className="markdown-content type-body min-w-0 break-words [overflow-wrap:anywhere]"
      value={value} components={components} transformNode={transformNode} streaming={streaming} effects={animate && streamed ? effects : undefined} />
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

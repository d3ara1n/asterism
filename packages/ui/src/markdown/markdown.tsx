import { MarkdownDocument, type MarkdownDocumentProps } from "@comark/react";
import type { MarkdownDocument as ParsedMarkdown, NodeTransform } from "comark";
import { fade, type FadeAnimation } from "comark/effects";
import { criticCss } from "comark-ui/react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { createContext, memo, Suspense, use, useContext, useDeferredValue, useEffect, useId, useMemo, useReducer, useState, type ComponentProps } from "react";

import { TooltipHint } from "../tooltip-hint";
import { externalWebUrl } from "../links";
import { markdownMessages } from "../messages/markdown";
import { CustomFence, frameCode, FramedCode, Tabs } from "./code";
import { Chart, fileControls, FileViewButton, Pre } from "./controls";
import { Diagram } from "./diagram";
import { parseResourceUrl } from "@asterism-app/sdk/contracts";
import { ResourceImage } from "./resource-image";
import { MarkdownLink } from "./link";
import { blockComponents, createMessageParser } from "./options";
import { scopedAnchors } from "./anchors";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext, MarkdownDocumentImagesContext, MarkdownStreamingContext } from "./presentation";
import { useDocumentImage } from "./document-image";

export type { MarkdownCodeBlockProps, MarkdownCodeBlockRenderer, MarkdownCodeBlocks, MarkdownDocumentImages } from "./presentation";
export { MarkdownStandaloneContext } from "./presentation";
export { useReducedMotion } from "./reduced-motion";
/** Supplies embedded remote images to document presentation below it; without a provider, documents show no remote images. */
export const MarkdownDocumentImagesProvider = MarkdownDocumentImagesContext.Provider;
/** Supplies custom fenced code block renderers (keyed by lowercase language) below it, bypassing the default code shell. */
export const MarkdownCodeBlocksProvider = MarkdownCodeBlocksContext.Provider;

type StreamingAnimation = FadeAnimation | "none";
const MarkdownAnimation = createContext<StreamingAnimation>("none");
export const MarkdownAnimationProvider = MarkdownAnimation.Provider;

// pace() clips unrevealed cells from the active row, causing background flicker and table reflow.
const reveal = (animation: FadeAnimation) => [fade({ animation, unit: "word", duration: 180 })];
const effects = { none: undefined, fade: reveal("fade"), blur: reveal("blur"), slide: reveal("slide") };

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
    if (typeof src !== "string") return <span>{alt}</span>;
    const address = parseResourceUrl(src);
    if (address) return <ResourceImage key={src} href={src} address={address} alt={alt ?? ""} title={title} />;
    const url = externalWebUrl(src);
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
  useEffect(addCriticStyles, []);
  return <MarkdownDocumentContext value={document}>
    <Suspense fallback={<div data-render-pending="markdown" />}>
      <MarkdownFrame {...frame} transformNode={transformNode} />
    </Suspense>
  </MarkdownDocumentContext>;
});

function MarkdownFrame({ result, streaming, transformNode }: {
  result: Promise<ParsedMarkdown>; streaming: boolean; transformNode: NodeTransform[];
}) {
  const value = use(result);
  const document = useContext(MarkdownDocumentContext);
  // Adding or removing effects remounts Comark's subtree. Keep the first streaming
  // frame's choice through the final parse, including when animations are off.
  const preference = streaming && !document ? use(MarkdownAnimation) : undefined;
  const [animation, setAnimation] = useState(preference);
  if (animation === undefined && preference !== undefined) setAnimation(preference);
  return <MarkdownStreamingContext value={streaming}>
    <MarkdownDocument data-markdown-root data-markdown-document={document || undefined}
      className="markdown-content type-body min-w-0 break-words [overflow-wrap:anywhere]"
      value={value} components={components} transformNode={transformNode} streaming={streaming} effects={document ? undefined : effects[animation ?? "none"]} />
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

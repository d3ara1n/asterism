import { MarkdownDocument, type MarkdownDocumentProps } from "@comark/react";
import type { ComarkParseFn, MarkdownDocument as ParsedMarkdown, NodeTransform } from "comark";
import { fade, type FadeAnimation } from "comark/effects";
import { textContent } from "comark/utils";
import { criticCss } from "comark-ui/react";
import { useI18n } from "@asterism-app/sdk/renderer";
import { createContext, memo, Suspense, use, useContext, useDeferredValue, useEffect, useId, useMemo, useState, type ComponentProps } from "react";

import { TooltipHint } from "../tooltip-hint";
import { externalWebUrl } from "../links";
import { markdownMessages } from "../messages/markdown";
import { CustomFence, frameCode, FramedCode, SourceBlock, Tabs } from "./code";
import { Chart, fileControls, FileViewButton, Pre } from "./controls";
import { Diagram } from "./diagram";
import { parseResourceUrl } from "@asterism-app/sdk/contracts";
import { ResourceImage } from "./resource-image";
import { MarkdownLink, StandardLink } from "./link";
import { blockComponents, createMessageParser, parseStandardMarkdown } from "./options";
import { scopedAnchors } from "./anchors";
import { markdownInput } from "./frame";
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

function WebImage({ src, alt, title }: ComponentProps<"img">) {
  const url = typeof src === "string" && externalWebUrl(src);
  return url ? <MarkdownImage key={url} src={url} alt={alt ?? ""} title={title} /> : <span>{alt}</span>;
}

function MarkdownTable(props: ComponentProps<"table">) {
  return <div className="markdown-table"><table {...props} /></div>;
}

const standardComponents: MarkdownDocumentProps["components"] = {
  a: StandardLink,
  img: WebImage,
  table: MarkdownTable,
  SourceBlock,
};

// Only the language and source belong to a standard fence, not Comark's presentation metadata.
const standardCode: NodeTransform = ({ tag, node, props }) => {
  if (tag === "pre") return { tag: "SourceBlock", props: { language: props.language ?? "text", code: textContent(node) } };
};

const messageComponents: MarkdownDocumentProps["components"] = {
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
    return <WebImage src={src} alt={alt} title={title} />;
  },
  table: MarkdownTable,
};

function useMarkdownFrame(source: string, streaming: boolean, parse: ComarkParseFn) {
  const [current, setCurrent] = useState(() => ({ source, streaming, parse, pending: true }));
  const input = markdownInput(current, source, streaming, parse);
  if (input !== current) setCurrent(input);
  const frame = useMemo(() => ({ result: input.parse(input.source, { streaming: input.streaming }), streaming: input.streaming }),
    [input.parse, input.source, input.streaming]);
  // A normal update reveals the result without waiting for a throttled Suspense retry
  // and admits the newest live source, if one arrived during this parse.
  useEffect(() => {
    if (!input.pending) return;
    let active = true;
    const settle = () => {
      if (active) setCurrent(value => value === input ? { ...value, pending: false } : value);
    };
    frame.result.then(settle, settle);
    return () => { active = false; };
  }, [frame.result, input]);
  // The streaming flag must change together with the document, not ahead of its final parse.
  return useDeferredValue(frame);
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
  const customBlocks = useContext(MarkdownCodeBlocksContext);
  const parse = useMemo(() => createMessageParser(Object.keys(customBlocks ?? {})), [customBlocks]);
  const viewLabel = useI18n().text(markdownMessages.fileView);
  const transforms = useMemo(() => [frameCode, fileControls(viewLabel)], [viewLabel]);
  useEffect(addCriticStyles, []);
  return <MarkdownSurface source={children} parse={parse} components={messageComponents} transforms={transforms}
    streaming={streaming} document={document} />;
});

const standardTransforms = [standardCode];
export const StandardMarkdown = memo(function StandardMarkdown({ children }: { children: string }) {
  return <MarkdownSurface source={children} parse={parseStandardMarkdown} components={standardComponents} transforms={standardTransforms} />;
});

function MarkdownSurface({ source, parse, components, transforms, streaming = false, document = false }: {
  source: string; parse: ComarkParseFn; components: MarkdownDocumentProps["components"]; transforms: NodeTransform[];
  streaming?: boolean; document?: boolean;
}) {
  const id = useId();
  const footnoteBackLabel = useI18n().text(markdownMessages.markdownFootnoteBack);
  const frame = useMarkdownFrame(source, streaming, parse);
  const transformNode = useMemo(() => [...transforms, scopedAnchors(`markdown-${id}-`, footnoteBackLabel)],
    [id, transforms, footnoteBackLabel]);
  return <MarkdownDocumentContext value={document}>
    <Suspense fallback={<div data-render-pending="markdown" />}>
      <MarkdownFrame {...frame} components={components} transformNode={transformNode} />
    </Suspense>
  </MarkdownDocumentContext>;
}

const MarkdownFrame = memo(function MarkdownFrame({ result, streaming, components, transformNode }: {
  result: Promise<ParsedMarkdown>; streaming: boolean; components: MarkdownDocumentProps["components"]; transformNode: NodeTransform[];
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
});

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

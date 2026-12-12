import { CachedMarkdown, Streamdown, type StreamdownProps } from "@lobehub/streamdown";
import { useI18n } from "@asterism-app/sdk/renderer";
import { useReducedMotion } from "./reduced-motion";
import { memo, useId, useMemo, useState } from "react";

import { TooltipHint } from "../tooltip-hint";
import { externalWebUrl } from "../links";
import { markdownMessages } from "../messages/markdown";
import { MarkdownCode } from "./code";
import { deferPendingFence, finishFenceLine, remarkDrainingFences, streamRemend } from "./fences";
import { MarkdownLink } from "./link";
import { markdownOptions } from "./options";
import { rehypeScopedAnchors } from "./anchors";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext, MarkdownDocumentImagesContext, MarkdownStreamingContext } from "./presentation";
import { useDocumentImage } from "./document-image";

export type { MarkdownCodeBlockProps, MarkdownCodeBlockRenderer, MarkdownCodeBlocks, MarkdownDocumentImages } from "./presentation";
/** Supplies embedded remote images to document presentation below it; without a provider, documents show no remote images. */
export const MarkdownDocumentImagesProvider = MarkdownDocumentImagesContext.Provider;
/** Supplies custom fenced code block renderers (keyed by lowercase language) below it, bypassing the default code shell. */
export const MarkdownCodeBlocksProvider = MarkdownCodeBlocksContext.Provider;

const components: NonNullable<StreamdownProps["components"]> = {
  a: ({ node: _node, ...props }) => <MarkdownLink {...props} />,
  img: ({ src, alt, title }) => {
    const url = typeof src === "string" ? externalWebUrl(src) : null;
    return url ? <MarkdownImage key={url} src={url} alt={alt ?? ""} title={title} /> : <span>{alt}</span>;
  },
  pre: ({ node, children }) => {
    const code = node?.children.find(child => child.type === "element" && child.tagName === "code");
    if (!code || code.type !== "element") return <pre>{children}</pre>;
    const classes = code.properties.className;
    const languageClass = Array.isArray(classes) ? classes.find(value => typeof value === "string" && value.startsWith("language-")) : undefined;
    const language = typeof languageClass === "string" ? languageClass.slice("language-".length) : "";
    const text = code.children.map(child => child.type === "text" ? child.value : "").join("");
    const state = code.properties.dataFenceState;
    return <MarkdownCode code={text} language={language}
      fence={state === "closed" || state === "pending" ? state : "open"} />;
  },
  table: ({ children }) => <div className="surface-tint my-4 overflow-x-auto rounded-lg p-1"><table>{children}</table></div>,
};

/**
 * Shared Markdown for every plugin; typography and KaTeX styles come from the host stylesheet (`.markdown-content`).
 * History and remounted items render statically with `CachedMarkdown`; live output mounts `Streamdown` and stays on it
 * after generation ends so the subtree does not remount and flash while `Streamdown` stops its frame loop and refolds
 * completed tail spans back into plain text.
 * Document presentation keeps the same parser and components, with wrapped code and non-navigating internal references.
 */
export const Markdown = memo(function Markdown({ children, streaming = false, document = false }: { children: string; streaming?: boolean; document?: boolean }) {
  const id = useId();
  const i18n = useI18n();
  const footnoteLabel = i18n.text(markdownMessages.markdownFootnotes);
  const footnoteBackLabel = i18n.text(markdownMessages.markdownFootnoteBack);
  const options = useMemo(() => ({ ...markdownOptions,
    remarkRehypeOptions: { footnoteLabel, footnoteBackLabel },
    rehypePlugins: [...markdownOptions.rehypePlugins, [rehypeScopedAnchors, { prefix: `markdown-${id}-` }]],
  } satisfies Omit<StreamdownProps, "content">), [id, footnoteLabel, footnoteBackLabel]);
  const [streamed, setStreamed] = useState(streaming);
  if (streaming && !streamed) setStreamed(true);
  const reducedMotion = useReducedMotion();
  const useStreamdown = !document && streamed && !reducedMotion;
  const finalSource = useStreamdown && !streaming ? children : null;
  const remarkPlugins = useMemo(() => finalSource === null ? markdownOptions.remarkPlugins
    : [...markdownOptions.remarkPlugins, remarkDrainingFences(finalSource)], [finalSource]);
  return <MarkdownDocumentContext value={document}><MarkdownStreamingContext value={streaming}>
    <div data-markdown-root className="markdown-content type-body min-w-0 break-words [overflow-wrap:anywhere]">
      {useStreamdown
        ? <Streamdown {...options} remarkPlugins={remarkPlugins} components={components} content={streaming ? children : finishFenceLine(children)}
            smoothing="balanced" granularity="word" remend={streamRemend} />
        : <CachedMarkdown {...options} components={components}>{streaming ? deferPendingFence(children) : children}</CachedMarkdown>}
    </div>
  </MarkdownStreamingContext></MarkdownDocumentContext>;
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

import { createContext, type ComponentType } from "react";

/** Static documents retain Markdown rendering without navigation or editing controls. */
export const MarkdownDocumentContext = createContext(false);
export const MarkdownStreamingContext = createContext(false);
/** Full raw Markdown source while live Streamdown smoothing is mounted; null for static CachedMarkdown. */
export const MarkdownRawSourceContext = createContext<string | null>(null);

/** Resolves an http(s) image URL to a data URL for document presentation, or rejects when the image is unavailable. */
export interface MarkdownDocumentImages { load(url: string): Promise<string> }
export const MarkdownDocumentImagesContext = createContext<MarkdownDocumentImages | null>(null);

/** Custom renderer for a fenced Markdown code block language, replacing the default code-block shell. */
export interface MarkdownCodeBlockProps {
  readonly language: string;
  readonly code: string;
  readonly streaming: boolean;
  readonly document: boolean;
}
export type MarkdownCodeBlockRenderer = ComponentType<MarkdownCodeBlockProps>;
export type MarkdownCodeBlocks = Readonly<Record<string, MarkdownCodeBlockRenderer>>;
export const MarkdownCodeBlocksContext = createContext<MarkdownCodeBlocks | null>(null);

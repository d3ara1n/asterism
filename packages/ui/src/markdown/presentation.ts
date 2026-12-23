import type { MarkdownCodeBlocks } from "@asterism-app/sdk/ui";
import { createContext } from "react";

export type { MarkdownCodeBlockProps, MarkdownCodeBlockRenderer, MarkdownCodeBlocks } from "@asterism-app/sdk/ui";

/** Static documents retain Markdown rendering without navigation or editing controls. */
export const MarkdownDocumentContext = createContext(false);
/** Standalone surfaces can display references but have no workbench navigation provider. */
export const MarkdownStandaloneContext = createContext(false);
export const MarkdownStreamingContext = createContext(false);

/** Resolves an http(s) image URL to a data URL for document presentation, or rejects when the image is unavailable. */
export interface MarkdownDocumentImages { load(url: string): Promise<string> }
export const MarkdownDocumentImagesContext = createContext<MarkdownDocumentImages | null>(null);

export const MarkdownCodeBlocksContext = createContext<MarkdownCodeBlocks | null>(null);

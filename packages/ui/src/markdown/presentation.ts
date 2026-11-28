import { createContext } from "react";

/** Static documents retain Markdown rendering without navigation or editing controls. */
export const MarkdownDocumentContext = createContext(false);
export const MarkdownStreamingContext = createContext(false);

/** Resolves an http(s) image URL to a data URL for document presentation, or rejects when the image is unavailable. */
export interface MarkdownDocumentImages { load(url: string): Promise<string> }
export const MarkdownDocumentImagesContext = createContext<MarkdownDocumentImages | null>(null);

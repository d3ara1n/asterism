import type { ReactNode } from "react";
import { MarkdownCodeBlocksProvider, type MarkdownCodeBlocks } from "@asterism-app/sdk/ui";
import { WidgetBlock } from "./WidgetBlock";

const widgetCodeBlocks: MarkdownCodeBlocks = {
  widget: WidgetBlock,
};

/** Enables inline fenced `widget` previews inside descendant Markdown renderers. */
export function WidgetMarkdownProvider({ children }: { children: ReactNode }) {
  return <MarkdownCodeBlocksProvider value={widgetCodeBlocks}>{children}</MarkdownCodeBlocksProvider>;
}

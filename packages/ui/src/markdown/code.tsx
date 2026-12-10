import { useI18n } from "@asterism-app/sdk/renderer";
import { Copy, WrapText } from "lucide-react";
import { memo, useContext, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { IconButton } from "../ui/icon-button";
import { CodeText } from "../code-view";
import { commonMessages } from "../messages/common";
import { markdownMessages } from "../messages/markdown";
import { isCodeBlockComplete } from "./code-complete";
import { MermaidDiagram } from "./mermaid";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext, MarkdownRawSourceContext, MarkdownStreamingContext, type MarkdownCodeBlockRenderer } from "./presentation";

/**
 * True while the message is still streaming OR Streamdown's smoothing queue is still
 * draining a truncated prefix of this fenced code block.
 */
function useCodeBlockStreaming(code: string): boolean {
  const streaming = useContext(MarkdownStreamingContext);
  const rawSource = useContext(MarkdownRawSourceContext);
  if (streaming) return true;
  if (rawSource === null) return false;
  return !isCodeBlockComplete(rawSource, code);
}

/** Subscribes to streaming state only for Mermaid blocks so regular code blocks do not rerender when generation ends. */
function StreamingMermaidDiagram({ code, children }: { code: string; children: ReactNode }) {
  const streaming = useCodeBlockStreaming(code);
  return <MermaidDiagram code={code} streaming={streaming}>{children}</MermaidDiagram>;
}

/** Subscribes to streaming state only for custom code blocks so regular code blocks do not rerender when generation ends. */
function StreamingCustomCodeBlock({ Renderer, language, code, document }: {
  Renderer: MarkdownCodeBlockRenderer;
  language: string;
  code: string;
  document: boolean;
}) {
  const streaming = useCodeBlockStreaming(code);
  return <Renderer language={language} code={code} streaming={streaming} document={document} />;
}

/** The fenced code body and language come directly from the Markdown AST; highlighting is handled by the shared Pierre view. */
export const MarkdownCode = memo(function MarkdownCode({ code, language }: { code: string; language: string }) {
  const i18n = useI18n();
  const documentMode = useContext(MarkdownDocumentContext);
  const customBlocks = useContext(MarkdownCodeBlocksContext);
  const CustomRenderer = customBlocks?.[language.toLowerCase()];
  const [copying, setCopying] = useState(false);
  const [lineWrapping, setLineWrapping] = useState(false);
  if (CustomRenderer) {
    return <StreamingCustomCodeBlock Renderer={CustomRenderer} language={language} code={code} document={documentMode} />;
  }
  const copy = async () => {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(code);
      toast.success(i18n.text(markdownMessages.markdownCopied));
    } catch (error) {
      console.error("Code could not be copied.", error);
      toast.error(i18n.text(markdownMessages.markdownCopyFailed));
    } finally { setCopying(false); }
  };
  const source = <CodeText contents={code} language={language} overflow={documentMode || lineWrapping ? "wrap" : "scroll"} themeType={documentMode ? "light" : "system"} />;
  // A small shell and sheet: the language and actions sit on a tint of the surrounding text color, the code on a nested sheet.
  return <div className="surface-tint my-4 rounded-lg p-1">
    <div className="flex items-center justify-between gap-2 py-0.5 pr-0.5 pl-2">
      <span className="min-w-0 truncate type-caption text-muted-foreground">{language || i18n.text(markdownMessages.markdownPlainText)}</span>
      {!documentMode && <div className="flex shrink-0 items-center gap-1">
        <IconButton size="icon-xs" label={i18n.text(commonMessages.wordWrap)} aria-pressed={lineWrapping}
          variant={lineWrapping ? "selected" : "ghost"} onClick={() => setLineWrapping(value => !value)}><WrapText /></IconButton>
        <IconButton size="icon-xs" label={i18n.text(markdownMessages.markdownCopyCode)} disabled={copying} onClick={() => { void copy(); }}><Copy /></IconButton>
      </div>}
    </div>
    <div className="overflow-hidden rounded-sm bg-card shadow-(--shadow-sheet)">
      {language.toLowerCase() === "mermaid"
        ? <StreamingMermaidDiagram code={code}>{source}</StreamingMermaidDiagram>
        : source}
    </div>
  </div>;
});

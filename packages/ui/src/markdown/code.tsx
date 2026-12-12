import { useI18n } from "@asterism-app/sdk/renderer";
import { Copy, WrapText } from "lucide-react";
import { memo, useContext, useState } from "react";
import { toast } from "sonner";

import { IconButton } from "../ui/icon-button";
import { CodeText } from "../code-view";
import { commonMessages } from "../messages/common";
import { markdownMessages } from "../messages/markdown";
import { MermaidDiagram } from "./mermaid";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext, MarkdownStreamingContext } from "./presentation";

/** The fenced code body and language come directly from the Markdown AST; highlighting is handled by the shared Pierre view. */
export const MarkdownCode = memo(function MarkdownCode({ code, language, fence }: {
  code: string; language: string; fence: "open" | "pending" | "closed";
}) {
  const documentMode = useContext(MarkdownDocumentContext);
  const streaming = useContext(MarkdownStreamingContext);
  const customBlocks = useContext(MarkdownCodeBlocksContext);
  const CustomRenderer = customBlocks?.[language.toLowerCase()];
  const status = fence === "closed" ? "complete" : streaming || fence === "pending" ? "streaming" : "incomplete";
  if (CustomRenderer) {
    return <CustomRenderer status={status} streaming={status !== "complete"} language={language} code={code} document={documentMode}
      source={<SourceBlock code={code} language={language} />} />;
  }
  return <SourceBlock code={code} language={language}
    diagram={language.toLowerCase() === "mermaid" && status !== "incomplete" ? status : undefined} />;
});

function SourceBlock({ code, language, diagram }: {
  code: string; language: string; diagram?: "streaming" | "complete";
}) {
  const i18n = useI18n();
  const documentMode = useContext(MarkdownDocumentContext);
  const [copying, setCopying] = useState(false);
  const [lineWrapping, setLineWrapping] = useState(false);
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
      {diagram
        ? <MermaidDiagram code={code} streaming={diagram === "streaming"}>{source}</MermaidDiagram>
        : source}
    </div>
  </div>;
}

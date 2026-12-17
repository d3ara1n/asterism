import { useI18n } from "@asterism-app/sdk/renderer";
import { WrapText } from "lucide-react";
import { memo, useContext, useState } from "react";

import { IconButton } from "../ui/icon-button";
import { CodeText } from "../code-view";
import { commonMessages } from "../messages/common";
import { markdownMessages } from "../messages/markdown";
import { CodeFrame, CopySourceButton } from "./code-frame";
import { MermaidBlock } from "./mermaid";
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
  if (language.toLowerCase() === "mermaid" && status !== "incomplete") {
    // Diagrams are read, not studied as source: the fallback source scrolls and the frame carries diagram actions instead of wrapping.
    return <MermaidBlock code={code} language={language} streaming={status === "streaming"}
      source={<CodeText contents={code} language={language} overflow={documentMode ? "wrap" : "scroll"} themeType={documentMode ? "light" : "system"} />} />;
  }
  return <SourceBlock code={code} language={language} />;
});

function SourceBlock({ code, language }: { code: string; language: string }) {
  const i18n = useI18n();
  const documentMode = useContext(MarkdownDocumentContext);
  const [lineWrapping, setLineWrapping] = useState(false);
  return <CodeFrame label={language || i18n.text(markdownMessages.markdownPlainText)} actions={!documentMode && <>
    <IconButton size="icon-xs" label={i18n.text(commonMessages.wordWrap)} aria-pressed={lineWrapping}
      variant={lineWrapping ? "selected" : "ghost"} onClick={() => setLineWrapping(value => !value)}><WrapText /></IconButton>
    <CopySourceButton code={code} />
  </>}>
    <CodeText contents={code} language={language} overflow={documentMode || lineWrapping ? "wrap" : "scroll"} themeType={documentMode ? "light" : "system"} />
  </CodeFrame>;
}

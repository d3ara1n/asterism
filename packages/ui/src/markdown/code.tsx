import type { NodeTransform } from "comark";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { sourceHighlighter, sourceParts } from "./highlight";
import { blockComponents } from "./options";
import { Pre } from "./controls";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext } from "./presentation";

/** A file viewer's source panel supplies its own code header. */
export const frameCode: NodeTransform = ({ tag, parent }) => {
  if (tag !== "pre" || parent?.[1].class === "cfs-source") return;
  return { tag: "FramedCode" };
};

// A code group's tab list is the header of its code, so its blocks render without their own frame.
const CodeGroupContext = createContext(false);

export function Tabs(props: { code?: unknown; children?: ReactNode }) {
  return <CodeGroupContext value={Boolean(props.code)}>
    <blockComponents.Tabs {...props} />
  </CodeGroupContext>;
}

export function BlockFrame({ label, status, children }: { label: string; status?: ReactNode; children: ReactNode }) {
  return <div className="markdown-frame" data-code-header="">
    <div className="markdown-frame-label type-caption">
      <span className="truncate">{label}</span>
      {status}
    </div>
    {children}
  </div>;
}

export function FramedCode({ filename, language, status, ...props }: { filename?: string; language?: string; status?: ReactNode; children?: ReactNode }) {
  const pre = <Pre {...props} language={language} filename={filename} />;
  return useContext(CodeGroupContext) ? pre : <BlockFrame label={filename || language || "text"} status={status}>{pre}</BlockFrame>;
}

/** Only mounted source views load a grammar. Successful previews never tokenize their fallback. */
export function SourceBlock({ code, language, status }: { code: string; language: string; status?: ReactNode }) {
  return <FramedCode language={language} status={status}>
    <SourceText key={language} language={language} code={code} />
  </FramedCode>;
}

function SourceText({ code, language }: { code: string; language: string }) {
  const [highlighter, setHighlighter] = useState<ReturnType<typeof sourceHighlighter> | undefined>(() => sourceHighlighter(language));
  useEffect(() => {
    if (!(highlighter instanceof Promise)) return;
    let active = true;
    void highlighter.then(loaded => { if (active) setHighlighter(loaded); });
    return () => { active = false; };
  }, [highlighter]);

  const children = useMemo(() => {
    if (highlighter instanceof Promise) return code;
    return sourceParts(code, highlighter).map(part => typeof part === "string" ? part
      : <span key={part.offset} style={part.htmlStyle}>{part.content}</span>);
  }, [code, highlighter]);
  return <code className="shiki" data-render-pending={highlighter instanceof Promise ? "" : undefined}>{children}</code>;
}

export function CustomFence(props: { language: string } & (
  { status: "streaming" } | { status: "complete" | "incomplete"; code: string }
)) {
  const document = useContext(MarkdownDocumentContext);
  const { language, status } = props;
  const Renderer = useContext(MarkdownCodeBlocksContext)?.[language.toLowerCase()];
  if (status === "streaming") return Renderer ? <Renderer status={status} language={language} document={document} /> : null;
  const { code } = props;
  const source = <SourceBlock language={language} code={code} />;
  return Renderer ? <Renderer status={status} language={language} code={code} document={document} source={source} /> : source;
}

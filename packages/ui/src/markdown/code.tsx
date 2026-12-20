import type { NodeTransform } from "comark";
import { createContext, useContext, type ReactNode } from "react";
import { blockComponents } from "./options";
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

export function FramedCode({ filename, language, ...props }: { filename?: string; language?: string; children?: ReactNode }) {
  const pre = <blockComponents.Pre {...props} language={language} filename={filename} />;
  return useContext(CodeGroupContext) ? pre : <BlockFrame label={filename || language || "text"}>{pre}</BlockFrame>;
}

export function CustomFence(props: { language: string } & (
  { status: "streaming" } | { status: "complete" | "incomplete"; code: string }
)) {
  const document = useContext(MarkdownDocumentContext);
  const { language, status } = props;
  const Renderer = useContext(MarkdownCodeBlocksContext)?.[language.toLowerCase()];
  if (status === "streaming") return Renderer ? <Renderer status={status} language={language} document={document} /> : null;
  const { code } = props;
  const source = <FramedCode language={language}><code>{code}</code></FramedCode>;
  return Renderer ? <Renderer status={status} language={language} code={code} document={document} source={source} /> : source;
}

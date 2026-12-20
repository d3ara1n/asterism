import type { NodeTransform } from "comark";
import { useContext, type ReactNode } from "react";
import { blockComponents } from "./options";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext, MarkdownStreamingContext } from "./presentation";

/** Tabs and file viewers already supply their own code header and panel. */
export const frameCode: NodeTransform = ({ tag, parent }) => {
  if (tag !== "pre" || parent?.[0] === "tabs-item" || parent?.[1].class === "cfs-source") return;
  return { tag: "FramedCode" };
};

export function BlockFrame({ label, children }: { label: string; children: ReactNode }) {
  return <div className="markdown-frame" data-code-header="">
    <div className="markdown-frame-label type-caption truncate">{label}</div>
    {children}
  </div>;
}

export function FramedCode({ filename, language, ...props }: { filename?: string; language?: string; children?: ReactNode }) {
  return <BlockFrame label={filename || language || "text"}>
    <blockComponents.Pre {...props} language={language} filename={filename} />
  </BlockFrame>;
}

/** SDK previews receive the original body, independent of Comark's highlighting and copy transformations. */
export function CustomFence({ code, language, closed }: { code: string; language: string; closed: boolean }) {
  const document = useContext(MarkdownDocumentContext);
  const streaming = useContext(MarkdownStreamingContext);
  const Renderer = useContext(MarkdownCodeBlocksContext)?.[language.toLowerCase()];
  const status = closed ? "complete" : streaming ? "streaming" : "incomplete";
  const source = <FramedCode language={language}><code>{code}</code></FramedCode>;
  return Renderer ? <Renderer status={status} streaming={!closed} language={language} code={code} document={document} source={source} /> : source;
}

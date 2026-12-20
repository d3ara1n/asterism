import { useContext } from "react";
import { blockComponents } from "./options";
import { MarkdownCodeBlocksContext, MarkdownDocumentContext, MarkdownStreamingContext } from "./presentation";

/** SDK previews receive the original body, independent of Comark's highlighting and copy transformations. */
export function CustomFence({ code, language, closed }: { code: string; language: string; closed: boolean }) {
  const document = useContext(MarkdownDocumentContext);
  const streaming = useContext(MarkdownStreamingContext);
  const Renderer = useContext(MarkdownCodeBlocksContext)?.[language.toLowerCase()];
  const status = closed ? "complete" : streaming ? "streaming" : "incomplete";
  const source = <blockComponents.Pre language={language}><code>{code}</code></blockComponents.Pre>;
  return Renderer ? <Renderer status={status} streaming={!closed} language={language} code={code} document={document} source={source} /> : source;
}

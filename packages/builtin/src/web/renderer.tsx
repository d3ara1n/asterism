import { TooltipHint, ToolHeader, ToolScrollArea, useToolResourceSubject, StandardMarkdown, cn } from "@asterism-app/sdk/ui";
import type { ReactNode } from "react";
import { Globe, Search, Download } from "lucide-react";
import { cardRenderer, creationEntry, toolRenderer, useI18n, type RendererModule, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { webResponseSchema, type Json, type WebDocument, type WebResponse } from "@asterism-app/sdk/contracts";
import { WebResource, CreateWeb, WebView, WebSearch, WebFetch } from "./contract";
import { webMessages as messages } from "../messages/web";
import { settledBodyViews } from "../shared/tool-views";
import { WebCard, WebHeader } from "./WebCard";

import { webCard as appearance } from "../shared/card-appearance.ts";
import styles from "./web.module.css";
import sharedStyles from "../shared/shared.module.css";
const field = (value: Json, key: string) => value && typeof value === "object" && !Array.isArray(value) && typeof value[key] === "string" ? value[key] : undefined;
const parseResponse = (data: Json | undefined) => { const parsed = webResponseSchema.safeParse(data); return parsed.success ? parsed.data : undefined; };

/** Source information row: domain · author · date; dates use only the calendar portion. */
function sourceLine(document: WebDocument) {
  return [new URL(document.url).hostname, document.author, ...document.dates?.map(date => date.value.slice(0, 10)) ?? []].filter(Boolean).join(" · ");
}
function ResponseFrame({ data, children }: { data: WebResponse; children: ReactNode }) {
  const i18n = useI18n();
  return <div className={styles.responseFrame}>
    {data.hints.map((hint, index) => <p key={index} className="type-caption">{hint.message}</p>)}
    {data.documents.length ? children : <p className="type-caption">{i18n.text(messages.noResults)}</p>}
  </div>;
}

/** Search results support source review: each shows only its title, source, and a two-line preview of the first content section; full content stays in result details. */
function SearchBody({ result }: ToolRenderProps) {
  const data = parseResponse(result?.data);
  if (!data) return null;
  return <ResponseFrame data={data}>
    <ToolScrollArea><ol className={styles.searchResults}>
      {data.documents.map((document, index) => {
        const preview = document.content[0]?.text.replace(/\s+/gu, " ").trim();
        return <li key={index} className={styles.searchResultItem}>
          <TooltipHint content={document.url}><a href={document.url} target="_blank" rel="noopener noreferrer"
            className={cn("type-label", styles.searchResultLink)}>{document.title || document.url}</a></TooltipHint>
          <p className={cn("type-caption", sharedStyles.truncate)}>{sourceLine(document)}</p>
          {preview && <TooltipHint content={preview}><p className={cn("type-caption", styles.searchPreview)}>{preview}</p></TooltipHint>}
        </li>;
      })}
    </ol></ToolScrollArea>
  </ResponseFrame>;
}

/** Fetch results represent specified pages: beneath the title and source, the full body is readable in a local scroll area, with truncation explanations outside the body. */
function FetchBody({ result }: ToolRenderProps) {
  const i18n = useI18n();
  const data = parseResponse(result?.data);
  if (!data) return null;
  return <ResponseFrame data={data}>
    {data.documents.map((document, index) => {
      const part = document.content.find(item => item.kind === "body") ?? document.content[0];
      return <article key={index} className={sharedStyles.stackSm}>
        <TooltipHint content={document.url}><a href={document.url} target="_blank" rel="noopener noreferrer"
          className={cn("type-label", styles.fetchLink)}>{document.title || document.url}</a></TooltipHint>
        <p className={cn("type-caption", sharedStyles.truncate)}>{sourceLine(document)}</p>
        {part && <ToolScrollArea className={styles.fetchBodyScroll} contentClassName={styles.fetchBodyContent}>
          {part.format === "markdown" ? <StandardMarkdown>{part.text}</StandardMarkdown> : <p className={cn("type-body", sharedStyles.preWrap)}>{part.text}</p>}
        </ToolScrollArea>}
        {part?.truncated && <p className="type-caption">{i18n.text(messages.truncated)}</p>}
      </article>;
    })}
  </ResponseFrame>;
}
function SearchHeader({ args, invocation, result }: ToolRenderProps) {
  const i18n = useI18n(), data = parseResponse(result?.data);
  return <ToolHeader label={i18n.text(messages.search)} subject={useToolResourceSubject(invocation.resource)} summary={field(args, "query")}
    meta={data && i18n.formatMessage(messages.results, { count: data.documents.length })} />;
}
function FetchHeader({ args, invocation }: ToolRenderProps) {
  return <ToolHeader label={useI18n().text(messages.fetch)} subject={useToolResourceSubject(invocation.resource)} summary={field(args, "url")} />;
}
export default {
  resources: [{ kind: WebResource.kind, label: messages.title, icon: <Globe size={16} />, card: appearance }],
  cards: [cardRenderer(WebView, { ...appearance, Body: WebCard, Header: WebHeader })],
  tools: [
    toolRenderer(WebSearch, { label: messages.search, icon: <Search size={14} />, ...settledBodyViews(SearchHeader, SearchBody) }),
    toolRenderer(WebFetch, { label: messages.fetch, icon: <Download size={14} />, ...settledBodyViews(FetchHeader, FetchBody) }),
  ],
  creations: [creationEntry(CreateWeb, { id: "asterism.builtin/web.blank", label: messages.title, icon: <Globe size={16} />, group: "resources", triggers: { menu: { initialInput: { title: "Web" } } } })],
} satisfies RendererModule;

import { useContext, useEffect, type ReactNode } from "react";
import { Check, ChevronDown, Copy, FileText, Table, WrapText } from "lucide-react";
import { css as codeCss, parts, start as startCode } from "comark-code/client";
import { css as chartCss, start as startCharts } from "comark-charts/client";
import type { NodeTransform } from "comark";
import { useI18n } from "@asterism-app/sdk/renderer";
import { commonMessages } from "../messages/common";
import { markdownMessages as messages } from "../messages/markdown";
import { TooltipHint } from "../tooltip-hint";
import { StatusIcon } from "../ui/status";
import { MarkdownDocumentContext, MarkdownStreamingContext } from "./presentation";

/** Comark owns copy, keyboard handling and wrap state. Its clients write English to their status slot;
 * expose the same button state through a localized live region instead. */
function CopyStatus({ kind }: { kind: "ck" | "cch" }) {
  const i18n = useI18n();
  return <>
    <span className={`${kind}-status`} hidden aria-hidden="true" />
    <span className="markdown-copy-status" role="status">
      <span data-copy-state="done">{i18n.text(messages.copied)}</span>
      <span data-copy-state="failed">{i18n.text(kind === "ck" ? messages.copyCodeFailed : messages.copyFailed)}</span>
    </span>
  </>;
}

export function Pre({ children, ...attrs }: { children?: ReactNode; [attribute: string]: unknown }) {
  const i18n = useI18n();
  const document = useContext(MarkdownDocumentContext);
  useEffect(() => startCode(codeCss), []);
  const { wrapper: { class: className, ...wrapper }, pre } = parts(attrs);
  const wrap = i18n.text(commonMessages.wordWrap), copy = i18n.text(messages.copyCode);
  return <div className={className} {...wrapper}>
    <pre {...pre}>{children}</pre>
    {!document && <>
      <div className="ck-bar">
        <button type="button" className="ck-wrap" aria-pressed={attrs.wrap === true} aria-label={wrap} title={wrap}><WrapText /></button>
        <button type="button" className="ck-copy" aria-label={copy} title={copy}>
          <Copy className="ck-copy-idle" /><Check className="ck-copy-done" />
        </button>
      </div>
      <CopyStatus kind="ck" />
    </>}
  </div>;
}

function ChartControls() {
  const i18n = useI18n();
  const copy = i18n.text(messages.chartImage), more = i18n.text(messages.copyMore);
  return <div className="cch-bar">
    <CopyStatus kind="cch" />
    <div className="cch-copy">
      <button type="button" className="cch-copy-main" data-chart-copy="image" aria-label={copy} title={copy}><Copy /><Check /></button>
      <button type="button" className="cch-copy-more" aria-label={more} title={more} aria-haspopup="menu" aria-expanded={false}><ChevronDown /></button>
      <div className="cch-menu" role="menu" aria-label={i18n.text(messages.copyAs)} hidden>
        <button type="button" role="menuitem" tabIndex={-1} data-chart-copy="table"><Table />
          <span><b>{i18n.text(messages.chartTable)}</b><small>{i18n.text(messages.chartCells)}</small></span>
        </button>
        <button type="button" role="menuitem" tabIndex={-1} data-chart-copy="markdown"><FileText />
          <span><b>Markdown</b><small>{i18n.text(messages.chartMarkdown)}</small></span>
        </button>
      </div>
    </div>
  </div>;
}

export function Chart({ type, title, description, svg, diagnostic, children }: {
  type?: string; title?: string; description?: string; svg?: string; diagnostic?: string; children?: ReactNode;
}) {
  const i18n = useI18n();
  const document = useContext(MarkdownDocumentContext);
  const streaming = useContext(MarkdownStreamingContext);
  useEffect(() => startCharts(chartCss), []);
  const warning = !streaming && (diagnostic || !svg) && <TooltipHint content={!document && diagnostic}>
    <span tabIndex={document ? undefined : 0} className="inline-flex items-center gap-1 type-caption">
      <StatusIcon tone="warning" className="size-3 shrink-0" />
      {i18n.text(svg ? messages.chartAdjusted : messages.chartFailed)}
    </span>
  </TooltipHint>;
  if (!svg) return <div>{warning}{children}</div>;
  return <figure className="cch" data-type={type}>
    {(title || warning) && <figcaption className="flex items-center gap-2">{title}{warning}</figcaption>}
    {description && <p className="cch-description">{description}</p>}
    <div className="cch-plot" dangerouslySetInnerHTML={{ __html: svg }} />
    {!document && <ChartControls />}
    <details className="cch-data"><summary>{i18n.text(messages.chartData)}</summary>{children}</details>
  </figure>;
}

export function fileControls(label: string): NodeTransform {
  return ({ tag, props }) => {
    if (props.class === "cfs-views") return { props: { ...props, "aria-label": label } };
    if (tag === "button" && props.class === "cfs-view") return { tag: "FileViewButton" };
  };
}

export function FileViewButton({ "data-view": view }: { "data-view": string }) {
  const i18n = useI18n();
  return <button type="button" className="cfs-view" data-view={view}>
    {i18n.text(view === "source" ? messages.fileSource : messages.filePreview)}
  </button>;
}

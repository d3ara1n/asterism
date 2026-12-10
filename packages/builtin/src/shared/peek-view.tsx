import { ScanSearch } from "lucide-react";
import { useI18n, type ToolRenderProps, type ToolRendererDefinition } from "@asterism-app/sdk/renderer";
import { HeaderExcerpt, StreamingScrollArea, ToolHeader, ToolScrollArea, useToolResourceSubject, StreamingPreview, Markdown, cn } from "@asterism-app/sdk/ui";
import type { PeekResult } from "@asterism-app/builtin-api/contracts";
import { peekMessages as messages } from "../messages/peek";
import { messageTarget } from "./message-target";
import { inputText, toolTextTail } from "./tool-preview";
import styles from "./shared.module.css";

function Header({ args, phase, invocation, result, target }: ToolRenderProps<PeekResult>) {
  const i18n = useI18n(), resource = useToolResourceSubject(invocation.resource);
  const recipient = messageTarget(target), question = inputText(args, "question");
  const status = phase === "input" ? messages.preparing : phase === "ready" ? messages.waiting
    : phase === "settled" ? result.kind === "succeeded" ? messages.done : null
      : messages[result?.data?.phase ?? "investigating"];
  return <ToolHeader label={i18n.text(messages.title)} subject={recipient ? <HeaderExcerpt text={recipient} /> : resource}
    summary={question && <HeaderExcerpt text={question} />}
    meta={status ? i18n.text(status) : undefined} />;
}

function InputBody({ args }: ToolRenderProps<PeekResult>) {
  const question = inputText(args, "question");
  return question ? <StreamingPreview><p className={cn("type-body", styles.preWrapAnywhere)}>{toolTextTail(question)}</p></StreamingPreview> : null;
}

/** Keep the question outside the report viewport, including before the first report delta. */
function Body({ args, phase, result }: ToolRenderProps<PeekResult>) {
  const i18n = useI18n(), question = inputText(args, "question"), report = result?.data?.report;
  const settled = phase === "settled", reportLabel = i18n.text(messages.report);
  return <div className={styles.toolStackSpacious}>
    {question && <section className={styles.peekSection}>
      <h4 className="type-caption">{i18n.text(messages.questionLabel)}</h4>
      <ToolScrollArea className={styles.peekQuestionScroll}><p className={cn("type-body", styles.preWrapAnywhere)}>{question}</p></ToolScrollArea>
    </section>}
    <section className={styles.peekSection}>
      <h4 className="type-caption">{reportLabel}</h4>
      <StreamingScrollArea label={reportLabel} initialScrollPosition={settled ? "start" : "end"}>
        {report ? <Markdown streaming={phase === "executing"}>{report}</Markdown>
          : <p className="type-caption">{i18n.text(settled ? messages.noReport : messages.noReportYet)}</p>}
      </StreamingScrollArea>
    </section>
  </div>;
}

export const peekViews = {
  label: messages.title, icon: <ScanSearch size={14} />,
  input: { headerRenderer: Header, bodyRenderer: InputBody, streaming: ({ args }) => !!inputText(args, "question") },
  execution: { headerRenderer: Header, bodyRenderer: Body, streaming: ({ result }) => !!result?.data?.report },
  result: { headerRenderer: Header, bodyRenderer: Body },
} satisfies ToolRendererDefinition<PeekResult>;

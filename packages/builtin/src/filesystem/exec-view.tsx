import { TooltipHint, HeaderExcerpt, StreamingScrollArea, Button, ToolHeader, ToolScrollArea, useToolResourceSubject, StreamingPreview, shellMessages as messages, cn } from "@asterism-app/sdk/ui";
import { useState } from "react";
import { Terminal, FileText } from "lucide-react";
import { toolRenderer, useI18n, useRendererApplication, type FreeformToolRenderProps } from "@asterism-app/sdk/renderer";
import { DirectoryExec } from "./exec-contract";
import { parseTimedSource, type ExecResult } from "@asterism-app/sdk/contracts";
import { toolTextTail } from "../shared/tool-preview";
import { ToolTiming } from "../shared/ToolTiming";
import shared from "../shared/shared.module.css";
import styles from "./filesystem.module.css";

function commandInput(text: string | null) {
  const source = parseTimedSource(text ?? "");
  return "body" in source ? source : undefined;
}

function Header({ text, phase, invocation, result }: FreeformToolRenderProps<ExecResult>) {
  const i18n = useI18n(), data = result?.data;
  const input = commandInput(text);
  return <ToolHeader label={i18n.text(messages.exec)} subject={useToolResourceSubject(invocation.resource)}
    summary={input?.body && <HeaderExcerpt text={input.body} font="mono" />}
    meta={<ToolTiming phase={phase} invocation={invocation} elapsedMs={data?.durationMs}
      timeout={input?.timeout} timedOut={data?.termination === "timeout"} />} />;
}

function Body({ text, phase, result }: FreeformToolRenderProps<ExecResult>) {
  const i18n = useI18n(), services = useRendererApplication();
  const [opening, setOpening] = useState(false), [error, setError] = useState(false);
  const data = result?.data;
  const settled = phase === "settled", command = commandInput(text)?.body;
  if (phase === "input") return command ? <StreamingPreview>
    <pre className={cn("type-code", styles.execPre)}>{toolTextTail(command)}</pre>
  </StreamingPreview> : null;
  const outputLabel = i18n.text(messages.output);
  return <div className={shared.toolStackSpacious}>
    {command !== undefined && <section className={styles.execSection}>
      <h4 className="type-caption">{i18n.text(messages.input)}</h4>
      <ToolScrollArea className={styles.execCommandScroll}><pre className={cn("type-code", styles.execPre)}>{command}</pre></ToolScrollArea>
    </section>}
    <section className={styles.execSection}>
      <h4 className="type-caption">{outputLabel}</h4>
      <StreamingScrollArea label={outputLabel} initialScrollPosition={settled ? "start" : "end"}>
        {data?.output ? <pre className={cn("type-code", styles.execPre)}>{data.output}</pre>
          : <p className="type-caption">{i18n.text(settled ? messages.empty : messages.noOutputYet)}</p>}
      </StreamingScrollArea>
    </section>
    {settled && data && <div className={cn("type-caption", styles.execMetaRow)}>
      <span className={styles.execMetaShell}>{i18n.text(messages.title)}: <span className="type-code">{data.shell}</span></span>
      {data.exitCode !== null && <span>{i18n.formatMessage(messages.exit, { code: data.exitCode })}</span>}
      {data.signal !== null && <span>{i18n.formatMessage(messages.signal, { signal: data.signal })}</span>}
      {data.termination !== "exited" && <span>{i18n.formatMessage(messages.termination, { reason: data.termination })}</span>}
    </div>}
    {data?.truncation && <div className={cn("type-caption", styles.execMetaRow)}>
      <span>{i18n.formatMessage(messages.truncated, { retained: data.truncation.retainedChars, total: data.truncation.totalChars })}</span>
      {services.capabilities?.openLocalFile !== false && <TooltipHint content={`${data.truncation.file}\n${i18n.text(messages.temporary)}`}><Button variant="link" disabled={opening}
        onClick={async () => {
          setOpening(true); setError(false);
          try { await services.openLocalFile(data.truncation!.file); }
          catch { setError(true); }
          finally { setOpening(false); }
        }}><FileText />{i18n.text(messages.openLog)}</Button></TooltipHint>}
      {error && <span role="alert" className={shared.destructive}>{i18n.text(messages.openFailed)}</span>}
    </div>}
  </div>;
}
export const execToolRenderer = toolRenderer(DirectoryExec, {
  label: messages.exec, icon: <Terminal size={14} />,
  input: { headerRenderer: Header, bodyRenderer: Body, streaming: ({ text }) => !!commandInput(text)?.body },
  execution: { headerRenderer: Header, bodyRenderer: Body, streaming: ({ result }) => !!result?.data?.output },
  result: { headerRenderer: Header, bodyRenderer: Body },
});

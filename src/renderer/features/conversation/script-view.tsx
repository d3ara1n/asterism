import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { useEffect, useMemo, useState } from "react";
import type { z } from "zod";
import { CircleCheck, Ellipsis, Waypoints, Wrench } from "lucide-react";
import { toolRenderer, useRendererTools, type FreeformToolRenderProps } from "@asterism-app/sdk/renderer";
import { parseTimedSource } from "@asterism-app/sdk/contracts";
import { CodeText } from "@asterism-app/ui/code-view";
import { JsonView, jsonViewText } from "@asterism-app/ui/json-view";
import { StreamingPreview } from "@asterism-app/ui/streaming-preview";
import { ToolDetailsSwitcher, ToolScrollArea } from "@asterism-app/ui/tool-content";
import { IconSummary } from "@asterism-app/ui/icon-summary";
import { ToolHeader } from "@asterism-app/ui/tool-header";
import { toolOutcomeLabels, toolOutcomeTone } from "@asterism-app/ui/tool-outcome";
import { StatusIcon } from "@asterism-app/ui/ui/status";
import { ResourceScript, ResourceScriptResult, type ScriptCall } from "@asterism-app/runtime/tools/core";
import { toolsMessages as messages } from "../../messages/tools";
import { useI18n } from "../../shared/i18n";
import { useVisibleClock } from "../../shared/visible-clock";
import { groupScriptCalls, scriptCallTotals, type ScriptCallGroup } from "./script-calls";
import { ScriptFiles } from "./script-files";

type Props = FreeformToolRenderProps<z.infer<typeof ResourceScriptResult.schema>>;
const language = "javascript";

function scriptCode(text: string | null): string {
  const source = parseTimedSource(text ?? "");
  return "body" in source ? source.body : text ?? "";
}
function scriptCalls(props: Props): readonly ScriptCall[] {
  return props.result?.data?.calls ?? [];
}
function scriptFiles(props: Props) {
  return props.phase === "settled" ? (props.result.data?.files ?? []) : [];
}

function ScriptTiming({ call, separator }: { call: Props; separator: boolean }) {
  const i18n = useI18n();
  const { startedAt, finishedAt } = call.invocation;
  const live = call.phase === "executing";
  const now = useVisibleClock(1000, live && startedAt !== undefined);
  const end = live ? now : finishedAt;
  if (startedAt === undefined || end === undefined) return null;
  const elapsed = Math.max(0, end - startedAt) / 1000;
  const timedOut = call.result?.kind === "failed" && call.result.error.code === "script_timeout";
  const source = live || timedOut ? parseTimedSource(call.text ?? "") : null;
  const limit = source && "body" in source ? source.timeout : undefined;
  return <>
    {separator && " · "}
    <span className={limit !== undefined ? "text-foreground" : undefined}>
      {i18n.formatMessage(messages.toolScriptElapsed, { seconds: live ? Math.floor(elapsed) : elapsed.toFixed(1) })}
    </span>
    {limit !== undefined && ` / ${i18n.formatMessage(messages.toolScriptElapsed, { seconds: limit })}`}
    {timedOut && ` · ${i18n.text(messages.toolScriptTimedOut)}`}
  </>;
}

/** Live progress counts settled calls against submitted calls; settled scripts show the total. Failures inside a successful script stay visible. */
function Header(props: Props) {
  const i18n = useI18n();
  const tools = useRendererTools();
  const calls = scriptCalls(props);
  const totals = scriptCallTotals(calls);
  const items = groupScriptCalls(calls, "tool").map(group => {
    const implementation = group.call.implementation?.id ?? null;
    return {
      key: group.key,
      icon: tools.icon(group.call.name, implementation) ?? <Wrench />,
      label: tools.label(group.call.name, implementation) ?? group.call.tool ?? group.call.name,
      count: group.count,
    };
  });
  const live = props.phase === "ready" || props.phase === "executing";
  const count = live ? `${totals.settled}/${totals.total}` : totals.total ? i18n.formatMessage(messages.toolScriptCalls, { count: totals.total }) : null;
  return <ToolHeader label={i18n.text(messages.toolResourceScript)} summary={items.length ? <IconSummary items={items} /> : undefined} meta={<>
    {count}
    {totals.failed > 0 && <span className="text-destructive"> · {i18n.formatMessage(messages.toolScriptFailedCount, { count: totals.failed })}</span>}
    {totals.partial > 0 && <> · {i18n.formatMessage(messages.toolScriptPartialCount, { count: totals.partial })}</>}
    <ScriptTiming call={props} separator={count !== null} />
  </>} />;
}

function GroupRow({ group, settled }: { group: ScriptCallGroup; settled: boolean }) {
  const i18n = useI18n();
  const tools = useRendererTools();
  const { call } = group;
  const implementation = call.implementation?.id ?? null;
  const name = tools.label(call.name, implementation) ?? call.tool ?? call.name;
  const icon = tools.icon(call.name, implementation) ?? <Wrench />;
  const status = group.running ? i18n.text(messages.toolScriptRunning)
    : group.queued ? i18n.text(messages.toolScriptQueued) : group.worst && i18n.text(toolOutcomeLabels[group.worst]);
  const failed = Object.entries(group.settled).reduce((sum, [kind, count]) =>
    toolOutcomeTone(kind as keyof typeof group.settled) === "error" ? sum + count : sum, 0);
  const live = !settled && group.running > 0;
  const now = useVisibleClock(1000, live && group.startedAt !== undefined);
  const end = live ? now : group.finishedAt;
  const elapsed = group.startedAt === undefined || end === undefined ? undefined : Math.max(0, end - group.startedAt) / 1000;
  return <li className="space-y-1">
    <div className="flex min-w-0 items-center gap-2 type-caption">
      <span className="inline-flex shrink-0 [&_svg]:size-3.5" aria-hidden="true">{icon}</span>
      <TooltipHint content={[name, call.resource?.title].filter(Boolean).join(" · ")}><span className="min-w-0 flex-1 truncate">
        {name}{call.resource?.title && <span className="text-muted-foreground"> · {call.resource.title}</span>}
      </span></TooltipHint>
      {group.count > 1 && <span className="shrink-0 tabular-nums text-muted-foreground">×{group.count}</span>}
      {failed > 0 && failed < group.count && <span className="shrink-0 text-destructive">
        {i18n.formatMessage(messages.toolScriptFailedCount, { count: failed })}
      </span>}
      {elapsed !== undefined && <span className="shrink-0 tabular-nums text-muted-foreground">
        {i18n.formatMessage(messages.toolScriptElapsed, { seconds: live ? Math.floor(elapsed) : elapsed.toFixed(1) })}
      </span>}
      {group.running ? <StatusIcon tone="progress" className="size-3 shrink-0" />
        : group.queued ? <Ellipsis aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
          : group.worst && <StatusIcon tone={toolOutcomeTone(group.worst)} icon={group.worst === "succeeded" ? CircleCheck : undefined} className="size-3 shrink-0" />}
      {status && <span className="sr-only">{status}</span>}
    </div>
    {group.diagnostics.map(diagnostic => <p key={diagnostic} className="pl-5.5 type-caption whitespace-pre-wrap break-words text-destructive">{diagnostic}</p>)}
  </li>;
}

function CallList({ calls, settled }: { calls: readonly ScriptCall[]; settled: boolean }) {
  const groups = groupScriptCalls(calls);
  if (!groups.length) return null;
  const content = <ul className="space-y-1.5">{groups.map(group => <GroupRow key={group.key} group={group} settled={settled} />)}</ul>;
  return settled ? <ToolScrollArea className="max-h-80">{content}</ToolScrollArea> : content;
}

function ResultScriptCode({ code }: { code: string }) {
  const [formatted, setFormatted] = useState<{ source: string; contents: string }>();
  useEffect(() => {
    let active = true;
    void import("./script-code").then(({ formatScriptCode }) => formatScriptCode(code)).then(contents => {
      if (active) setFormatted({ source: code, contents });
    });
    return () => { active = false; };
  }, [code]);
  return <CodeText contents={formatted?.source === code ? formatted.contents : code} language={language} lineNumbers overflow="wrap" />;
}

/** Each entry is one log() emission; numbering keeps multiline values and repeated shapes distinct. */
function ScriptLogs({ logs }: { logs: readonly string[] }) {
  return <ol className="flex min-w-0 flex-col gap-3">
    {logs.map((entry, index) => <li key={index} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
      <span aria-hidden="true" className="font-mono text-xs leading-relaxed tabular-nums text-muted-foreground">#{index + 1}</span>
      <JsonView value={entry} scrollable={false} />
    </li>)}
  </ol>;
}

function hasScriptDetails(props: Props): boolean {
  return props.showCallDetails !== false && (!!props.text || (props.result?.data?.logs.length ?? 0) > 0
    || (props.phase === "settled" && props.result.data?.value !== undefined));
}

function ScriptDetails(props: Props) {
  const i18n = useI18n();
  const code = scriptCode(props.text);
  const parsed = parseTimedSource(props.text ?? "");
  const raw = "error" in parsed || parsed.timeout !== undefined ? props.text : null;
  const logs = props.result?.data?.logs;
  const logText = useMemo(() => logs?.map(entry => jsonViewText(entry)) ?? [], [logs]);
  const value = props.phase === "settled" ? props.result.data?.value : undefined;
  return <ToolDetailsSwitcher stateKey="asterism/resource-script-details" items={[
    ...("body" in parsed && code ? [{ value: "code", label: i18n.text(messages.toolScriptCode), text: code,
      render: () => props.phase === "settled" ? <ResultScriptCode code={code} />
        : <CodeText contents={code} language={language} lineNumbers overflow="wrap" /> }] : []),
    ...(raw ? [{ value: "input", label: i18n.text(messages.toolScriptInput), text: raw }] : []),
    ...(logText.length > 0 ? [{ value: "logs", label: i18n.text(messages.toolScriptLogs), text: logText,
      render: () => <ScriptLogs logs={logText} /> }] : []),
    ...(value !== undefined ? [{ value: "result", label: i18n.text(messages.toolScriptValue), text: jsonViewText(value) }] : []),
  ]} />;
}

function Body(props: Props) {
  const files = scriptFiles(props);
  return <>
    <CallList calls={scriptCalls(props)} settled={props.phase === "settled"} />
    {hasScriptDetails(props) && <ScriptDetails {...props} />}
    {files.length > 0 && <ScriptFiles files={files} />}
  </>;
}
const scriptBody = { headerRenderer: Header, bodyRenderer: Body,
  hasBody: (props: Props) => scriptCalls(props).length > 0 || hasScriptDetails(props) || scriptFiles(props).length > 0 };
const hasPreview = (props: Props) => scriptCode(props.text).length > 0;
/** Calls, logs, return value, and source replace the shell's raw argument and result details. */
export const scriptToolRenderer = toolRenderer({ ...ResourceScriptResult, tool: ResourceScript }, {
  label: messages.toolResourceScript, icon: <Waypoints className="size-3.5" />, details: false,
  input: { headerRenderer: Header, hasBody: hasPreview, streaming: hasPreview,
    bodyRenderer: props => <StreamingPreview><CodeText contents={scriptCode(props.text)} language={language} lineNumbers overflow="wrap" /></StreamingPreview> },
  execution: { ...scriptBody, streaming: props => scriptCalls(props).length > 0 || (props.showCallDetails !== false && (props.result?.data?.logs.length ?? 0) > 0) },
  result: scriptBody,
});

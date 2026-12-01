import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { textMessages } from "./messages/text";
import { characterCount, formatCount } from "@asterism-app/ui/format-count";
import { toolsMessages } from "@asterism-app/ui/messages/tools";
import { Diff, useI18n, type ToolRenderProps, type ToolRendererDefinition } from "@asterism-app/sdk/renderer";
import type { Json, ToolResult } from "@asterism-app/sdk/contracts";
import { useMemo } from "react";
import { textChangeDiff, type TextRead, type ReportedTextChange, type ReportedTextReplace } from "@asterism-app/builtin-api/contracts";
import { inputField, inputText, toolTextTail, editPreviewText, editIntents } from "./shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT, diffBodyPreview, textBodyPreview } from "./shared/tool-body";
import { displayLine, displayText } from "./shared/text-row";
import { CodeRows, CodeText } from "@asterism-app/ui/code-view";
import { ToolHeader } from "@asterism-app/ui/tool-header";
import { ToolScrollArea, useToolResourceSubject } from "@asterism-app/ui/tool-content";
import { StreamingPreview } from "@asterism-app/ui/streaming-preview";

function TextReadHeader({ target, invocation, result }: ToolRenderProps<TextRead>) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  const data = result?.data;
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextRead)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className="font-mono">{path}</span></TooltipHint>}
    meta={data && i18n.formatMessage(textMessages.toolTextLines, { shown: data.rows.length, total: data.totalLines })} />;
}
function TextWriteHeader({ target, args, invocation, result }: ToolRenderProps<ReportedTextChange>) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  const content = inputText(args, "content");
  const count = useMemo(() => content === undefined ? undefined : characterCount(content), [content]);
  const data = result?.data;
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextWrite)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className="font-mono">{path}</span></TooltipHint>}
    meta={<>{data && <>+{data.added} −{data.removed}{count !== undefined && " · "}</>}
      {count !== undefined && i18n.formatMessage(textMessages.toolTextCharacters, { count: formatCount(count) })}</>} />;
}
function TextEditHeader({ target, args, invocation, result }: ToolRenderProps<ReportedTextChange>) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  const edits = inputField(args, "edits");
  const data = result?.data;
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextEdit)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className="font-mono">{path}</span></TooltipHint>}
    meta={<>{data && <>+{data.added} −{data.removed}</>}
      {Array.isArray(edits) && <>{data && " · "}{i18n.formatMessage(textMessages.toolTextEdits, { count: edits.length })}</>}</>} />;
}

function TextReplaceHeader({ target, args, invocation, result }: ToolRenderProps<ReportedTextReplace>) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  const data = result?.data;
  const mode = i18n.formatMessage(inputField(args, "regex") === true ? textMessages.toolTextRegex : textMessages.toolTextLiteral);
  const flags = inputText(args, "flags");
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextReplace)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className="font-mono">{path}</span></TooltipHint>}
    meta={<>{mode}{flags ? ` /${flags}` : ""}{data && <> · {i18n.formatMessage(textMessages.toolTextMatches, { count: data.matches })} · +{data.added} −{data.removed}</>}</>} />;
}
function TextReplaceBody(props: ToolRenderProps<ReportedTextReplace>) {
  const i18n = useI18n();
  if (props.result?.data) return <TextChangeBody result={props.result} />;
  const find = inputText(props.args, "find"), replacement = inputText(props.args, "replace");
  if (props.phase === "input") return <StreamingPreview><div className="flex flex-col gap-2">
    {find !== undefined && <>
      <p className="type-caption text-muted-foreground">{i18n.formatMessage(textMessages.toolTextFind)}</p>
      <InputTailRows text={find} />
    </>}
    {replacement !== undefined && <>
      <p className="type-caption text-muted-foreground">{i18n.formatMessage(textMessages.toolTextReplacement)}</p>
      <InputTailRows text={replacement} />
    </>}
  </div></StreamingPreview>;
  return <div className="space-y-2">
    <p className="type-caption text-muted-foreground">{i18n.formatMessage(textMessages.toolTextFind)}</p>
    <TextBodyPreview text={find ?? ""} />
    <p className="type-caption text-muted-foreground">{i18n.formatMessage(textMessages.toolTextReplacement)}</p>
    <TextBodyPreview text={replacement ?? ""} />
  </div>;
}

function InputTailRows({ text, filename }: { text: string; filename?: string }) {
  const tail = toolTextTail(text).split("\n");
  const firstLine = text.split("\n").length - tail.length + 1;
  return <CodeRows rows={tail.map((content, index) => ({ line: firstLine + index, content }))} filename={filename} />;
}
function InputTail(props: { text: string; filename?: string }) {
  return <StreamingPreview><InputTailRows {...props} /></StreamingPreview>;
}
function EditPreview({ args }: { args: Json }) {
  return <InputTail text={editPreviewText(args)} />;
}
function TextWriteBody(props: ToolRenderProps<ReportedTextChange>) {
  const content = inputText(props.args, "content");
  const filename = inputText(props.target, "path");
  if (props.phase === "input") return <InputTail text={content ?? ""} filename={filename} />;
  const diff = props.result?.data ? textChangeDiff(props.result.data) : "";
  if (diff) return <DiffBodyPreview diff={diff} />;
  return content !== undefined ? <TextBodyPreview text={content} filename={filename} /> : <TextChangeBody result={props.result} />;
}
/** Edit input is complete once the call is submitted, so a failed attempt still states every operation the model requested. */
function EditIntents({ args }: { args: Json }) {
  const intents = useMemo(() => editIntents(args), [args]);
  if (!intents.length) return null;
  return <ToolScrollArea className="max-h-80"><div className="flex min-w-0 flex-col gap-3">
    {intents.map(intent => <div key={intent.index} className="flex min-w-0 flex-col gap-1">
      <p className="type-caption flex min-w-0 items-baseline gap-1.5 font-mono">
        <span className="shrink-0 text-muted-foreground">#{intent.index}</span>
        <span className="shrink-0">{intent.op}</span>
        {intent.anchor && <span className="shrink-0 text-muted-foreground">L{intent.anchor.line}</span>}
        {intent.end && intent.end.line !== intent.anchor?.line && <span className="shrink-0 text-muted-foreground">–L{intent.end.line}</span>}
      </p>
      {intent.body.length > 0 && <CodeText contents={intent.body.map(displayLine).join("\n")} language="text" overflow="wrap" />}
    </div>)}
  </div></ToolScrollArea>;
}
function TextEditBody(props: ToolRenderProps<ReportedTextChange>) {
  if (props.result?.data) return <TextChangeBody result={props.result} />;
  return props.result ? <EditIntents args={props.args} /> : <EditPreview args={props.args} />;
}

/** User views consume saved text and diffs without displaying or regenerating model anchors. */
function TextReadBody({ result, target }: ToolRenderProps<TextRead>) {
  const i18n = useI18n();
  const data = result?.data;
  const rows = data?.rows.slice(0, TOOL_BODY_LINE_LIMIT).map(row => ({ line: row.line, content: displayText(row) }));
  return data ? <div className="flex flex-col gap-2">
    <ToolScrollArea><CodeRows rows={rows ?? []} filename={inputText(target, "path")} /></ToolScrollArea>
    <OmittedLines count={data.rows.length - (rows?.length ?? 0)} />
    {data.noFinalNewline && <p className="type-caption">{i18n.formatMessage(textMessages.toolTextNoFinalNewline)}</p>}
    {data.nextOffset !== null && <p className="type-caption">{i18n.formatMessage(textMessages.toolTextMore, { line: data.nextOffset })}</p>}
  </div> : null;
}
function TextChangeBody({ result }: { result: ToolResult<ReportedTextChange> | null }) {
  const i18n = useI18n();
  const data = result?.data;
  const diff = data ? textChangeDiff(data) : "";
  return data ? diff
    ? <DiffBodyPreview diff={diff} />
    : <p className="type-caption">{data.changed ? i18n.formatMessage(toolsMessages.toolNoOutput) : i18n.formatMessage(textMessages.toolTextUnchanged)}</p>
    : null;
}

function OmittedLines({ count }: { count: number }) {
  const i18n = useI18n();
  return count > 0 ? <p className="type-caption">{i18n.formatMessage(textMessages.toolTextPreviewOmitted, { count })}</p> : null;
}
function TextBodyPreview({ text, filename }: { text: string; filename?: string }) {
  const preview = useMemo(() => textBodyPreview(text), [text]);
  return <div className="flex flex-col gap-2">
    <ToolScrollArea><CodeRows rows={preview.rows} filename={filename} /></ToolScrollArea>
    <OmittedLines count={preview.omitted} />
  </div>;
}
/** Every hunk reaches the diff control, which folds unchanged regions itself; the body bounds height instead of dropping changes. */
function DiffBodyPreview({ diff }: { diff: string }) {
  const preview = useMemo(() => diffBodyPreview(diff), [diff]);
  if (!preview) return <TextBodyPreview text={diff} />;
  return <ToolScrollArea className="max-h-80"><Diff diff={preview} syntax="plain" /></ToolScrollArea>;
}

const readView = { headerRenderer: TextReadHeader, bodyRenderer: TextReadBody };
const writeView = { headerRenderer: TextWriteHeader, bodyRenderer: TextWriteBody };
const editView = { headerRenderer: TextEditHeader, bodyRenderer: TextEditBody };
const replaceView = { headerRenderer: TextReplaceHeader, bodyRenderer: TextReplaceBody };
export const textReadViews = {
  input: { headerRenderer: TextReadHeader }, execution: readView, result: readView,
} satisfies ToolRendererDefinition<TextRead>;
export const textWriteViews = {
  input: { ...writeView, streaming: ({ args }) => !!inputText(args, "content") },
  execution: writeView, result: writeView,
} satisfies ToolRendererDefinition<ReportedTextChange>;
export const textEditViews = {
  input: { ...editView, streaming: ({ args }) => editPreviewText(args).trim().length > 0 },
  execution: editView, result: editView,
} satisfies ToolRendererDefinition<ReportedTextChange>;
export const textReplaceViews = {
  input: { ...replaceView, streaming: ({ args }) => !!inputText(args, "find") || !!inputText(args, "replace") },
  execution: replaceView, result: replaceView,
} satisfies ToolRendererDefinition<ReportedTextReplace>;

import { TooltipHint, characterCount, formatCount, toolsMessages, Diff, CodeRows, CodeText, ToolHeader, ToolScrollArea, useToolResourceSubject, StreamingPreview, cn } from "@asterism-app/sdk/ui";
import { textMessages } from "./messages/text";
import { useI18n, type ToolRenderProps, type ToolRendererDefinition, type FreeformToolRenderProps, type FreeformToolRendererDefinition } from "@asterism-app/sdk/renderer";
import { parseWriteInput } from "./shared/write-input";
import type { Json, ToolResult } from "@asterism-app/sdk/contracts";
import { useMemo } from "react";
import { type TextRead, type TextChange, type TextReplace } from "@asterism-app/builtin-api/contracts";
import { inputField, inputText, toolTextTail, editPreviewText, editIntents } from "./shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT, diffBodyPreview, textBodyPreview } from "./shared/tool-body";
import { displayLine, displayText } from "./shared/text-row";
import styles from "./shared/shared.module.css";

function TextReadHeader({ target, invocation, result }: ToolRenderProps<TextRead>) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  const data = result?.data;
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextRead)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className={styles.mono}>{path}</span></TooltipHint>}
    meta={data && i18n.formatMessage(textMessages.toolTextLines, { shown: data.rows.length, total: data.totalLines })} />;
}
function TextWriteHeader({ text, invocation, result }: FreeformToolRenderProps<TextChange>) {
  const i18n = useI18n();
  const { path, content } = parseWriteInput(text) ?? {};
  const count = useMemo(() => content === undefined ? undefined : characterCount(content), [content]);
  const data = result?.data;
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextWrite)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className={styles.mono}>{path}</span></TooltipHint>}
    meta={<>{data && <>+{data.added} −{data.removed}{count !== undefined && " · "}</>}
      {count !== undefined && i18n.formatMessage(textMessages.toolTextCharacters, { count: formatCount(count) })}</>} />;
}
function TextEditHeader({ target, args, invocation, result }: ToolRenderProps<TextChange>) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  const edits = inputField(args, "edits");
  const data = result?.data;
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextEdit)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className={styles.mono}>{path}</span></TooltipHint>}
    meta={<>{data && <>+{data.added} −{data.removed}</>}
      {Array.isArray(edits) && <>{data && " · "}{i18n.formatMessage(textMessages.toolTextEdits, { count: edits.length })}</>}</>} />;
}

function TextReplaceHeader({ target, args, invocation, result }: ToolRenderProps<TextReplace>) {
  const i18n = useI18n();
  const path = inputText(target, "path");
  const data = result?.data;
  const mode = i18n.formatMessage(inputField(args, "regex") === true ? textMessages.toolTextRegex : textMessages.toolTextLiteral);
  const flags = inputText(args, "flags");
  return <ToolHeader label={i18n.formatMessage(textMessages.toolTextReplace)}
    subject={useToolResourceSubject(invocation.resource)}
    summary={path && <TooltipHint content={path}><span className={styles.mono}>{path}</span></TooltipHint>}
    meta={<>{mode}{flags ? ` /${flags}` : ""}{data && <> · {i18n.formatMessage(textMessages.toolTextMatches, { count: data.matches })} · +{data.added} −{data.removed}</>}</>} />;
}
function TextReplaceBody(props: ToolRenderProps<TextReplace>) {
  const i18n = useI18n();
  if (props.result?.data) return <TextChangeBody result={props.result} />;
  const find = inputText(props.args, "find"), replacement = inputText(props.args, "replace");
  if (props.phase === "input") return <StreamingPreview><div className={styles.toolStack}>
    {find !== undefined && <>
      <p className="type-caption">{i18n.formatMessage(textMessages.toolTextFind)}</p>
      <InputTailRows text={find} />
    </>}
    {replacement !== undefined && <>
      <p className="type-caption">{i18n.formatMessage(textMessages.toolTextReplacement)}</p>
      <InputTailRows text={replacement} />
    </>}
  </div></StreamingPreview>;
  return <div className={styles.toolStack}>
    <p className="type-caption">{i18n.formatMessage(textMessages.toolTextFind)}</p>
    <TextBodyPreview text={find ?? ""} />
    <p className="type-caption">{i18n.formatMessage(textMessages.toolTextReplacement)}</p>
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
function TextWriteBody(props: FreeformToolRenderProps<TextChange>) {
  const { content, path: filename } = parseWriteInput(props.text) ?? {};
  if (props.phase === "input") return content ? <InputTail text={content} filename={filename} /> : null;
  const diff = props.result?.data?.diff ?? "";
  if (diff) return <DiffBodyPreview diff={diff} />;
  return content !== undefined ? <TextBodyPreview text={content} filename={filename} /> : <TextChangeBody result={props.result} />;
}
/** Edit input is complete once the call is submitted, so a failed attempt still states every operation the model requested. */
function EditIntents({ args }: { args: Json }) {
  const intents = useMemo(() => editIntents(args), [args]);
  if (!intents.length) return null;
  return <ToolScrollArea className={styles.toolScrollTall}><div className={styles.toolStackSpacious}>
    {intents.map(intent => <div key={intent.index} className={styles.editIntent}>
      <p className={cn("type-caption", styles.editIntentHeader)}>
        <span className={styles.shrinkMuted}>#{intent.index}</span>
        <span className={styles.shrink}>{intent.op}</span>
        {intent.anchor && <span className={styles.shrinkMuted}>L{intent.anchor.line}</span>}
        {intent.end && intent.end.line !== intent.anchor?.line && <span className={styles.shrinkMuted}>–L{intent.end.line}</span>}
      </p>
      {intent.body.length > 0 && <CodeText contents={intent.body.map(displayLine).join("\n")} language="text" overflow="wrap" />}
    </div>)}
  </div></ToolScrollArea>;
}
function TextEditBody(props: ToolRenderProps<TextChange>) {
  if (props.result?.data) return <TextChangeBody result={props.result} />;
  return props.result ? <EditIntents args={props.args} /> : <EditPreview args={props.args} />;
}

/** User views consume saved text and diffs without displaying or regenerating model anchors. */
function TextReadBody({ result, target }: ToolRenderProps<TextRead>) {
  const i18n = useI18n();
  const data = result?.data;
  const rows = data?.rows.slice(0, TOOL_BODY_LINE_LIMIT).map(row => ({ line: row.line, content: displayText(row) }));
  return data ? <div className={styles.toolStack}>
    <ToolScrollArea><CodeRows rows={rows ?? []} filename={inputText(target, "path")} /></ToolScrollArea>
    <OmittedLines count={data.rows.length - (rows?.length ?? 0)} />
    {data.noFinalNewline && <p className="type-caption">{i18n.formatMessage(textMessages.toolTextNoFinalNewline)}</p>}
    {data.nextOffset !== null && <p className="type-caption">{i18n.formatMessage(textMessages.toolTextMore, { line: data.nextOffset })}</p>}
  </div> : null;
}
function TextChangeBody({ result }: { result: ToolResult<TextChange> | null }) {
  const i18n = useI18n();
  const data = result?.data;
  const diff = data?.diff ?? "";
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
  return <div className={styles.toolStack}>
    <ToolScrollArea><CodeRows rows={preview.rows} filename={filename} /></ToolScrollArea>
    <OmittedLines count={preview.omitted} />
  </div>;
}
/** Every hunk reaches the diff control, which folds unchanged regions itself; the body bounds height instead of dropping changes. */
function DiffBodyPreview({ diff }: { diff: string }) {
  const preview = useMemo(() => diffBodyPreview(diff), [diff]);
  if (!preview) return <TextBodyPreview text={diff} />;
  return <ToolScrollArea className={styles.toolScrollTall}><Diff diff={preview} syntax="plain" /></ToolScrollArea>;
}

const readView = { headerRenderer: TextReadHeader, bodyRenderer: TextReadBody };
const writeView = { headerRenderer: TextWriteHeader, bodyRenderer: TextWriteBody };
const editView = { headerRenderer: TextEditHeader, bodyRenderer: TextEditBody };
const replaceView = { headerRenderer: TextReplaceHeader, bodyRenderer: TextReplaceBody };
export const textReadViews = {
  input: { headerRenderer: TextReadHeader }, execution: readView, result: readView,
} satisfies ToolRendererDefinition<TextRead>;
export const textWriteViews = {
  input: { ...writeView, streaming: ({ text }) => !!parseWriteInput(text)?.content },
  execution: writeView, result: writeView,
} satisfies FreeformToolRendererDefinition<TextChange>;
export const textEditViews = {
  input: { ...editView, streaming: ({ args }) => editPreviewText(args).trim().length > 0 },
  execution: editView, result: editView,
} satisfies ToolRendererDefinition<TextChange>;
export const textReplaceViews = {
  input: { ...replaceView, streaming: ({ args }) => !!inputText(args, "find") || !!inputText(args, "replace") },
  execution: replaceView, result: replaceView,
} satisfies ToolRendererDefinition<TextReplace>;

import { History } from "lucide-react";
import { inputFileName } from "@asterism-app/builtin-api/contracts";
import { toolRenderer, useI18n, useRendererObject, type ToolRenderProps, type ToolResultRenderProps } from "@asterism-app/sdk/renderer";
import { cn, JsonView, StatusLabel, ToolHeader, ToolScrollArea, toolOutcomeLabels, toolOutcomeTone } from "@asterism-app/sdk/ui";
import { contextRecallMessages as messages } from "../../messages/context-recall";
import { FilePreview } from "../../shared/attachments";
import { summarizeToolCall } from "../../shared/tool-summary";
import shared from "../../shared/shared.module.css";
import { contextRecallArgs, ContextRecallResult, type ContextRecallData } from "./contract";

function Header({ args, result }: ToolRenderProps<ContextRecallData>) {
  const i18n = useI18n();
  const data = result?.data;
  if (!data) {
    const ref = contextRecallArgs.safeParse(args).data?.ref;
    const label = !ref ? messages.title : ref.startsWith("A") ? messages.attachment : messages.exchange;
    return <ToolHeader label={i18n.text(label)} meta={ref} />;
  }
  if ("attachment" in data) {
    return <ToolHeader label={i18n.text(messages.attachment)} subject={inputFileName(data.attachment)} meta={data.ref} />;
  }
  const call = summarizeToolCall(data.name, data.input, null);
  return <ToolHeader label={i18n.text(messages.exchange)} subject={call.name} summary={call.subject} meta={data.ref} />;
}

function Body({ result }: ToolResultRenderProps<ContextRecallData>) {
  const i18n = useI18n();
  const { content } = useRendererObject();
  const data = result.data;
  if (!data) return null;
  if ("attachment" in data) return <FilePreview part={data.attachment} content={content} />;

  return <ToolScrollArea contentClassName={shared.toolStackSpacious}>
    <div className={shared.stackXs}>
      <div className={cn("type-caption", shared.rowSm)}>
        <span>{i18n.text(messages.originalCall)}</span>
        <span className={cn(shared.mono, shared.breakAll)}>{data.name}</span>
        <StatusLabel tone={toolOutcomeTone(data.outcome)}>{i18n.text(toolOutcomeLabels[data.outcome])}</StatusLabel>
      </div>
      <JsonView value={data.input.kind === "structured" ? data.input.value : data.input.text} scrollable={false} />
    </div>
    <div className={shared.stackXs}>
      <p className="type-caption">{i18n.text(messages.recordedResult)}</p>
      {data.result.map((part, index) => part.kind === "text"
        ? <JsonView key={index} value={part.text} scrollable={false} />
        : <FilePreview key={index} part={part} content={content} />)}
    </div>
  </ToolScrollArea>;
}

const header = { headerRenderer: Header, bodyRenderer: null };
export const contextRecallToolRenderer = toolRenderer(ContextRecallResult, {
  label: messages.title, icon: <History size={14} />,
  input: header, execution: header,
  result: { headerRenderer: Header, bodyRenderer: Body, hasBody: ({ result }) => result.data != null },
});

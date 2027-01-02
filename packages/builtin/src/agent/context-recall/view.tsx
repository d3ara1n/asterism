import { History } from "lucide-react";
import { inputFileName } from "@asterism-app/builtin-api/contracts";
import { toolRenderer, useI18n, useRendererResource, type ToolRenderProps, type ToolResultRenderProps } from "@asterism-app/sdk/renderer";
import { ToolHeader } from "@asterism-app/sdk/ui";
import { contextRecallMessages as messages } from "../../messages/context-recall";
import { FilePreview } from "../../shared/attachments";
import { contextRecallArgs, ContextRecallResult, type ContextRecallData } from "./contract";

function Header({ args, result }: ToolRenderProps<ContextRecallData>) {
  const i18n = useI18n();
  const data = result?.data;
  const position = data ?? contextRecallArgs.safeParse(args).data;
  return <ToolHeader label={i18n.text(messages.attachment)} subject={data ? inputFileName(data.attachment) : undefined} meta={position && `#${position.record} · ${position.part}`} />;
}

function Body({ result }: ToolResultRenderProps<ContextRecallData>) {
  const { content } = useRendererResource();
  return result.data ? <FilePreview part={result.data.attachment} content={content} /> : null;
}

const header = { headerRenderer: Header, bodyRenderer: null };
export const contextRecallToolRenderer = toolRenderer(ContextRecallResult, {
  label: messages.attachment, icon: <History size={14} />,
  input: header, execution: header,
  result: { headerRenderer: Header, bodyRenderer: Body, hasBody: ({ result }) => result.data != null },
});

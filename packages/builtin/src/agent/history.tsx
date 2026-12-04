import { recordRenderer, useI18n, type RecordRenderer } from "@asterism-app/sdk/renderer";
import { Brain, MessageSquareText, Wrench, Info } from "lucide-react";

import { displayInputParts, inputSummary, Execution, ToolExecution, AgentInputMessage, ContextSummary } from "@asterism-app/builtin-api/contracts";
import { Badge } from "@asterism-app/ui/ui/badge";
import { conversationMessages } from "../messages/conversation";
import { messageAppearance, messageSenderLabel } from "./message-presentation";

/** History rows distinguish message sources, thinking, and output through structured record data. */
const RowText = ({ label, className }: { label: string; className?: string }) => <span className={`block truncate leading-5 ${className ?? ""}`}>{label}</span>;
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export const agentRecordViews: RecordRenderer[] = [
  recordRenderer(ToolExecution, {
    icon: <Wrench className="size-4" />,
    preview: "detail",
    label: data => {
      const block = data.input;
      if (block.kind !== "toolcall") return "";
      const args = record(block.input?.kind === "structured" ? block.input.value : null), target = record(args.target);
      const tool = block.name === "resource_call" && typeof args.tool === "string" ? args.tool : block.name;
      return typeof target.path === "string" ? `${tool} · ${target.path}` : tool;
    },
  }),
  recordRenderer(ContextSummary, {
    icon: <Info className="size-4" />,
    preview: "primary",
    label: (data, context) => `${context.text(conversationMessages.contextSummary)} · ${data.summary}`,
  }),
  recordRenderer(AgentInputMessage, {
    icon: data => {
      const { Icon } = messageAppearance[data.sender.kind];
      return <Icon className={data.sender.kind === "user" ? "size-4 text-primary-text" : "size-4"} />;
    },
    preview: "primary",
    label: (data, context) => data.sender.kind === "user" ? inputSummary(data.parts)
      : `${context.text(messageSenderLabel(data.sender))} · ${inputSummary(displayInputParts(data))}`,
    Row: ({ label }) => <RowText label={label} className="font-medium" />,
  }),
  recordRenderer(Execution, {
    icon: data => data.block.kind === "thinking" ? <Brain className="size-4" />
      : data.block.kind === "toolcall" ? <Wrench className="size-4" /> : <MessageSquareText className="size-4" />,
    preview: data => data.block.kind === "text" ? "primary" : data.block.kind === "thinking" ? "omit" : "detail",
    label: data => {
      const block = data.block;
      if (block.kind !== "toolcall") return block.kind === "thinking" ? block.text || block.summary : block.text;
      const args = record(block.input?.kind === "structured" ? block.input.value : null), target = record(args.target);
      const tool = block.name === "resource_call" && typeof args.tool === "string" ? args.tool : block.name;
      return typeof target.path === "string" ? `${tool} · ${target.path}` : tool;
    },
    Row: ({ data, label }) => {
      const i18n = useI18n();
      return <span className="flex min-w-0 items-center gap-2">
        <RowText label={label} className={data.block.kind === "thinking" ? "italic text-muted-foreground" : undefined} />
        {!data.block.complete && <Badge variant="outline">{i18n.formatMessage(conversationMessages.incomplete)}</Badge>}
      </span>;
    },
  }),
];

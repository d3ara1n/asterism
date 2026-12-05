import type { ToolOutcome } from "@asterism-app/sdk/contracts";
import { recordRenderer, type RecordRenderContext, type RecordRenderer } from "@asterism-app/sdk/renderer";
import { Brain, MessageSquareText, Wrench, Info } from "lucide-react";

import { displayInputParts, inputSummary, Execution, ToolExecution, AgentInputMessage, ContextSummary, type AgentInputPart, type AgentResponseBlock } from "@asterism-app/builtin-api/contracts";
import { conversationMessages } from "../messages/conversation";
import { messageAppearance } from "./message-presentation";

type ToolCallBlock = Extract<AgentResponseBlock, { kind: "toolcall" }>;

function unwrapToolName(block: Pick<ToolCallBlock, "name" | "input" | "draft">): string {
  if (block.name === "resource_call") {
    const value = block.input?.kind === "structured" ? block.input.value : null;
    if (value && typeof value === "object" && !Array.isArray(value) && typeof value.tool === "string") return value.tool;
  } else if (block.name === "resource_call_text") {
    const text = block.input?.kind === "freeform" ? block.input.text : block.draft?.kind === "freeform" ? block.draft.text : null;
    const match = text ? /^([^\s]+) ([^\s]+)\r?\n/.exec(text) : null;
    if (match?.[2]) return match[2];
  }
  return block.name;
}

function toolCallDetail(block: Pick<ToolCallBlock, "name" | "input" | "draft" | "invocation">, outcome: ToolOutcome | null, context: RecordRenderContext): string {
  const implementation = outcome?.implementation?.id ?? block.invocation?.implementation?.id ?? null;
  return context.toolLabel(block.name, implementation) ?? unwrapToolName(block);
}

function inputCopyText(parts: readonly AgentInputPart[]): string | undefined {
  return parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n").trim() || undefined;
}

/** History rows identify event types uniformly while carrying concise landmarks and copyable bodies. */
export const agentRecordViews: RecordRenderer[] = [
  recordRenderer(ToolExecution, {
    icon: <Wrench className="size-4" />,
    preview: "detail",
    title: () => conversationMessages.recordToolCall,
    detail: (data, context) => toolCallDetail(data.input, data.output, context),
    status: data => data.output === null ? "incomplete" : undefined,
  }),
  recordRenderer(ContextSummary, {
    icon: <Info className="size-4" />,
    preview: "primary",
    title: () => conversationMessages.recordContextSummary,
    detail: data => data.summary,
    copyText: data => data.summary,
  }),
  recordRenderer(AgentInputMessage, {
    icon: data => {
      const { Icon } = messageAppearance[data.sender.kind];
      return <Icon className={data.sender.kind === "user" ? "size-4 text-primary-text" : "size-4"} />;
    },
    preview: "primary",
    title: data => data.sender.kind === "user" ? conversationMessages.recordUserMessage
      : data.sender.kind === "agent" ? conversationMessages.recordAgentMessage
        : conversationMessages.recordResourceEvent,
    detail: data => inputSummary(displayInputParts(data)),
    copyText: data => inputCopyText(displayInputParts(data)),
  }),
  recordRenderer(Execution, {
    icon: data => data.block.kind === "thinking" ? <Brain className="size-4" />
      : data.block.kind === "toolcall" ? <Wrench className="size-4" /> : <MessageSquareText className="size-4" />,
    preview: data => data.block.kind === "text" ? "primary" : data.block.kind === "thinking" ? "omit" : "detail",
    title: data => data.block.kind === "thinking" ? conversationMessages.recordThinking
      : data.block.kind === "toolcall" ? conversationMessages.recordToolCall : conversationMessages.recordModelReply,
    detail: (data, context) => {
      const { block } = data;
      if (block.kind === "toolcall") return toolCallDetail(block, block.outcome, context);
      return block.kind === "thinking" ? block.text || block.summary : block.text;
    },
    copyText: data => {
      const { block } = data;
      if (block.kind === "toolcall") return undefined;
      return block.kind === "thinking" ? block.text || block.summary : block.text;
    },
    status: data => !data.block.complete ? "incomplete" : undefined,
  }),
];

import { parseResourceCallText, withValues, type ToolOutcome } from "@asterism-app/sdk/contracts";
import { recordRenderer, type RecordRenderContext, type RecordRenderer } from "@asterism-app/sdk/renderer";
import { Brain, MessageSquareText, Wrench, Info } from "lucide-react";

import { displayInputParts, inputSummary, Execution, ToolExecution, AgentInputMessage, ContextCheckpoint, ContextPruning, type AgentInputPart, type AgentResponseBlock } from "@asterism-app/builtin-api/contracts";
import { conversationMessages } from "../messages/conversation";
import { messageAppearance } from "./message-presentation";
import { checkpointDisplay } from "./checkpoint-display";

import shared from "../shared/shared.module.css";
type ToolCallBlock = Extract<AgentResponseBlock, { kind: "toolcall" }>;

function unwrapToolName(block: Pick<ToolCallBlock, "name" | "input" | "draft">): string {
  if (block.name === "resource_call") {
    const value = block.input?.kind === "structured" ? block.input.value : null;
    if (value && typeof value === "object" && !Array.isArray(value) && typeof value.tool === "string") return value.tool;
  } else if (block.name === "resource_call_text") {
    const text = block.input?.kind === "freeform" ? block.input.text : block.draft?.kind === "freeform" ? block.draft.text : null;
    if (text) return parseResourceCallText(text)?.tool ?? block.name;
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
    icon: <Wrench size={16} />,
    title: () => conversationMessages.recordToolCall,
    detail: (data, context) => toolCallDetail(data.input, data.output, context),
    status: data => data.output === null ? "incomplete" : undefined,
  }),
  recordRenderer(ContextPruning, {
    icon: <Info size={16} />,
    title: () => conversationMessages.recordContextPruning,
    detail: data => {
      const count = Object.keys(data.reasons).length;
      return count > 0 ? withValues(conversationMessages.pruningCompleted, { count }) : conversationMessages.pruningNoChanges;
    },
  }),
  recordRenderer(ContextCheckpoint, {
    icon: <Info size={16} />,
    title: () => conversationMessages.recordContextCompaction,
    detail: data => {
      const checkpoint = checkpointDisplay(data);
      return checkpoint.kind === "native" && !checkpoint.text
        ? withValues(conversationMessages.nativeCheckpoint, { protocol: checkpoint.protocol, model: checkpoint.model })
        : checkpoint.text;
    },
    copyText: data => checkpointDisplay(data).text,
  }),
  recordRenderer(AgentInputMessage, {
    icon: data => {
      const { Icon } = messageAppearance[data.sender.kind];
      return <Icon size={16} className={data.sender.kind === "user" ? shared.primaryText : undefined} />;
    },
    title: data => data.sender.kind === "user" ? conversationMessages.recordUserMessage
      : data.sender.kind === "agent" ? conversationMessages.recordAgentMessage
        : conversationMessages.recordResourceEvent,
    detail: data => inputSummary(displayInputParts(data)),
    copyText: data => inputCopyText(displayInputParts(data)),
  }),
  recordRenderer(Execution, {
    icon: data => data.block.kind === "thinking" ? <Brain size={16} />
      : data.block.kind === "toolcall" ? <Wrench size={16} /> : <MessageSquareText size={16} />,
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

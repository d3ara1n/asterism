import { Send } from "@asterism-app/builtin-api/contracts";
import type { ModelBlock, ToolOutcome } from "@asterism-app/sdk/contracts";
import { ChatSend, chatMessageSchema } from "../../messaging/contract.ts";
import { MeshSend } from "../../mesh/contract.ts";
import { inputField } from "../../shared/tool-preview.ts";
import { AgentSend, ReactorSend } from "../send/contract.ts";

export type SentPreview = { text: string } | { attachments: number };

function previewParts(parts: readonly ({ kind: "text"; text: string } | { kind: "file" | "file-reference" })[]): SentPreview | undefined {
  const text = parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n").trim();
  if (text) return { text };
  const attachments = parts.filter(part => part.kind !== "text").length;
  return attachments ? { attachments } : undefined;
}

/** A completed Send confirms its submitted parts. For a partial Chat send, only the returned receipt is evidence of content. */
export function sentPreview(
  { name, input }: Pick<Extract<ModelBlock, { kind: "toolcall" }>, "name" | "input">, outcome: ToolOutcome,
): SentPreview | undefined {
  const implementation = outcome.implementation?.id;
  if (implementation !== AgentSend.id && implementation !== ReactorSend.id && implementation !== MeshSend.id && implementation !== ChatSend.id) return undefined;
  if (outcome.kind === "succeeded" && name === "resource_call" && input?.kind === "structured") {
    const sent = Send.argsSchema.safeParse(inputField(input.value, "args"));
    if (sent.success) return previewParts(sent.data.parts);
  }
  if (implementation === ChatSend.id && (outcome.kind === "succeeded" || outcome.kind === "partial")) {
    const receipt = chatMessageSchema.shape.parts.safeParse(inputField(outcome.data, "parts"));
    if (receipt.success) return previewParts(receipt.data);
  }
  return undefined;
}

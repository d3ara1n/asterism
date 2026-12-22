import { Buffer } from "node:buffer";
import { z } from "zod";
import type { Json, NativeCheckpoint, ThinkingLevel } from "@asterism-app/sdk/contracts";
import { compactionFailure, invalidCompactionOutput } from "../compaction.ts";
import { ModelFailure, type ResolvedInputPart } from "../contract.ts";
import { mappedEffort, type Body } from "../request-encoding.ts";
import { pickNative, type LanguageModelProtocol, type ProtocolRequest } from "./contract.ts";
import { anthropicUsage } from "./anthropic-usage.ts";
import { freeformSchema, functionEncoding, functionInput, invalidResponse, record, ToolStream } from "./stream.ts";

/** In-band Messages errors can arrive over HTTP 200. Keep their category distinct from the actual status. */
const messageStatus = new Map([
  ["api_error", 500], ["overloaded_error", 529], ["rate_limit_error", 429], ["request_too_large", 413],
  ["authentication_error", 401], ["permission_error", 403], ["not_found_error", 404],
  ["billing_error", 400], ["invalid_request_error", 400],
]);

const nativeKeys = ["signature", "redactedData"] as const;
const ratios: Record<Exclude<ThinkingLevel, "off">, number> = {
  minimal: 0.02, low: 0.1, medium: 0.3, high: 0.6, xhigh: 0.9, max: 0.95,
};

function checkpoint(checkpoint: NativeCheckpoint): { signature: string; text: string } {
  const payload = checkpoint.payload;
  if (checkpoint.protocol !== "anthropic" || !payload || typeof payload !== "object" || Array.isArray(payload)
    || typeof payload.signature !== "string" || !payload.signature.trim() || !checkpoint.text?.trim())
    throw compactionFailure("The Messages checkpoint is invalid.");
  return { signature: payload.signature, text: checkpoint.text };
}

function file(part: ResolvedInputPart, toolResult = false): Body {
  if (part.kind === "text") return { type: "text", text: part.text };
  const bytes = Buffer.from(part.data.buffer, part.data.byteOffset, part.data.byteLength);
  const text = part.mediaType === "text/plain" && !toolResult;
  const data = bytes.toString(text ? "utf8" : "base64");
  if (part.mediaType.startsWith("image/"))
    return { type: "image", source: { type: "base64", media_type: part.mediaType, data } };
  return { type: "document", source: { type: text ? "text" : "base64", media_type: part.mediaType, data },
    ...(part.filename ? { title: part.filename } : {}) };
}

function messages(request: ProtocolRequest): Body[] {
  const result: { role: "user" | "assistant"; content: Body[] }[] = [];
  const add = (role: "user" | "assistant", content: Body[]) => {
    if (!content.length) return;
    const previous = result.at(-1);
    if (previous?.role === role) previous.content.push(...content);
    else result.push({ role, content });
  };
  if (request.checkpoint) {
    const saved = checkpoint(request.checkpoint);
    add("assistant", [{ type: "compaction", signature: saved.signature, content: saved.text }]);
  }
  for (const item of request.messages) {
    if (item.kind === "input" || item.kind === "context") add("user", item.parts.map(part => file(part)));
    else if (item.kind === "result") add("user", [{
      type: "tool_result", tool_use_id: item.callId, is_error: item.error,
      content: item.parts.some(part => part.kind === "file") ? item.parts.map(part => file(part, true))
        : item.parts.map(part => part.kind === "text" ? part.text : "").join("\n"),
    }]);
    else if (item.kind === "output") {
      const parts: Body[] = [];
      for (const part of item.parts) {
        if (part.kind === "text") parts.push({ type: "text", text: part.text });
        else if (part.kind === "toolcall") parts.push({
          type: "tool_use", id: part.callId, name: part.name, input: functionInput(part.input),
        });
        else {
          const native = record(part.continuation);
          if (typeof native.redactedData === "string") parts.push({ type: "redacted_thinking", data: native.redactedData });
          else if (part.text || typeof native.signature === "string") parts.push({
            type: "thinking", thinking: part.text, ...(typeof native.signature === "string" ? { signature: native.signature } : {}),
          });
        }
      }
      add("assistant", parts);
    }
  }
  return result;
}

function encode(request: ProtocolRequest, body: Body, headers: Headers) {
  const mapping = request.compatibility;
  const level = request.settings.thinking;
  const max = request.maxOutputTokens ?? 4096;
  body.max_tokens = max;
  if (request.instructions) body.system = [{ type: "text", text: request.instructions }];
  body.messages = messages(request);
  if (request.tools.length) body.tools = request.tools.map(tool => ({
    name: tool.name, description: tool.description,
    input_schema: tool.kind === "structured" ? tool.parameters : freeformSchema,
    eager_input_streaming: true,
  }));
  if (level !== null) {
    let effort = mapping.levels[level];
    if (level === "off") {
      body.thinking = { type: "disabled" };
    } else if (mapping.has("customThinkingBudgets")) {
      // The total cap includes thinking. Never extend it to fit the budget.
      const budget = mapping.budgets[level] ?? Math.max(1024, Math.floor(max * ratios[level]));
      body.thinking = { type: "enabled", budget_tokens: budget };
    } else {
      body.thinking = { type: "adaptive", display: "summarized" };
      effort = mappedEffort(level, mapping, { minimal: "low" });
    }
    if (effort != null) body.output_config = { effort };
  }
  if (request.purpose !== "probe" && mapping.has("messagesPromptCaching")) body.cache_control = { type: "ephemeral" };
  if (request.compact) body.compaction = { type: "summarize" };
  const betas = [];
  if (request.compact || request.checkpoint) betas.push("compact-2026-09-04");
  if (request.messages.some(item => item.kind !== "output"
    && item.parts.some(part => part.kind === "file" && part.mediaType === "application/pdf")))
    betas.push("pdfs-2024-09-25");
  if (betas.length) headers.set("anthropic-beta", [headers.get("anthropic-beta"), ...betas].filter(Boolean).join(","));
}

type CompactionBlock = { kind: "compaction"; text: string; signature?: string; closed?: boolean };
type Block = CompactionBlock
  | { kind: "text" | "thinking"; id: string; signature?: string }
  | { kind: "redacted"; id: string; redactedData: string }
  | { kind: "tool"; tool: ToolStream; initial?: string };

const checkpointRejection = z.object({
  error: z.object({ details: z.object({ error_code: z.enum(["compaction_signature_invalid", "compaction_content_mismatch"]) }) }),
});

export const anthropicMessages: LanguageModelProtocol = {
  id: "anthropic",
  continuationFormat: "anthropic/1",
  // Existing unversioned Anthropic connections use v1. Custom endpoints supply their own full prefix.
  endpoint: base => base === "https://api.anthropic.com" ? base + "/v1/messages" : base + "/messages",
  streamErrorStatus: type => messageStatus.get(type),
  encode,
  restore: value => pickNative(value, nativeKeys),
  replaysThinking: (part, native) => Boolean(part.text || typeof native.signature === "string" || typeof native.redactedData === "string"),
  probeSucceeded: body => body.error == null && body.type === "message" && body.role === "assistant" && Array.isArray(body.content),
  compaction: {
    validate: value => { checkpoint(value); },
    rejectsCheckpoint: value => checkpointRejection.safeParse(value).success,
  },
  decoder(request, sink) {
    const blocks = new Map<number, Block>();
    const meter = anthropicUsage();
    let compaction: CompactionBlock | undefined;
    let stopReason: string | undefined;
    let duplicateCompaction = false;
    const get = (value: unknown) => {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) invalidResponse("Messages block index is invalid.");
      const block = blocks.get(value);
      if (!block) invalidResponse("Messages updated an inactive content block.");
      return block;
    };
    const emitText = (block: { id: string }, text: string) => {
      if (text) sink.emit({ type: "part.delta", partId: block.id, delta: text });
    };
    return {
      accept(event) {
        if (event.type === "message_start") {
          const message = record(event.message);
          if (typeof message.id === "string") sink.responseId = message.id;
          sink.usage = meter.observe(sink.usage, message.usage, false);
        } else if (event.type === "message_delta") {
          sink.usage = meter.observe(sink.usage, event.usage, true);
          const delta = record(event.delta);
          if (typeof delta.stop_reason === "string") stopReason = delta.stop_reason;
        } else if (event.type === "message_stop") {
          if (!stopReason) invalidResponse("Messages finished without a stop reason.");
          const reason = stopReason === "end_turn" || stopReason === "stop_sequence" ? "stop"
            : stopReason === "max_tokens" || stopReason === "model_context_window_exceeded" ? "length"
            : stopReason === "tool_use" ? "tool-calls" : stopReason === "refusal" ? "content-filter" : "other";
          sink.finish(reason, stopReason);
        } else if (event.type === "content_block_start") {
          const index = event.index;
          if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || blocks.has(index))
            invalidResponse("Messages block index is invalid or duplicated.");
          const content = record(event.content_block);
          let block: Block;
          if (content.type === "text" || content.type === "thinking") {
            const kind = content.type;
            block = { kind, id: `${kind}:${index}` };
            sink.emit({ type: "part.start", part: { id: block.id, kind } });
            const initial = kind === "text" ? content.text : content.thinking;
            if (typeof initial === "string") emitText(block, initial);
            if (typeof content.signature === "string") block.signature = content.signature;
          } else if (content.type === "redacted_thinking") {
            if (typeof content.data !== "string") invalidResponse("Messages redacted thinking has no data.");
            block = { kind: "redacted", id: `thinking:${index}`, redactedData: content.data };
            sink.emit({ type: "part.start", part: { id: block.id, kind: "thinking" } });
          } else if (content.type === "tool_use") {
            if (typeof content.id !== "string" || !content.id || typeof content.name !== "string" || !content.name)
              invalidResponse("Messages tool call is missing its id or name.");
            const tool = new ToolStream(sink, content.id, content.name, functionEncoding(request.tools, content.name));
            block = { kind: "tool", tool };
            if (content.input != null && Object.keys(record(content.input)).length) block.initial = JSON.stringify(content.input);
          } else if (content.type === "compaction") {
            block = { kind: "compaction", text: typeof content.content === "string" ? content.content : "",
              signature: typeof content.signature === "string" ? content.signature : undefined };
            if (block.text) sink.sample("text", block.text);
            duplicateCompaction ||= compaction !== undefined;
            compaction = block;
          } else {
            throw new ModelFailure("unsupported_content", "The provider returned unsupported response content.", undefined, "model");
          }
          blocks.set(index, block);
        } else if (event.type === "content_block_delta") {
          const block = get(event.index);
          const delta = record(event.delta);
          if (delta.type === "input_json_delta") {
            if (block.kind !== "tool" || typeof delta.partial_json !== "string") invalidResponse("Invalid Messages tool argument delta.");
            if (block.initial) invalidResponse("Messages supplied both complete and incremental tool input.");
            block.tool.delta(delta.partial_json);
          } else if (delta.type === "text_delta" && block.kind === "text" && typeof delta.text === "string") emitText(block, delta.text);
          else if (delta.type === "thinking_delta" && block.kind === "thinking" && typeof delta.thinking === "string") emitText(block, delta.thinking);
          else if (delta.type === "signature_delta" && (block.kind === "thinking" || block.kind === "compaction") && typeof delta.signature === "string")
            block.signature = (block.signature ?? "") + delta.signature;
          else if (delta.type === "compaction_delta" && block.kind === "compaction" && typeof delta.content === "string") {
            sink.sample("text", delta.content);
            block.text += delta.content;
          }
        } else if (event.type === "content_block_stop") {
          const block = get(event.index);
          blocks.delete(event.index as number);
          if (block.kind === "tool") block.tool.end(block.initial);
          else if (block.kind === "compaction") block.closed = true;
          else {
            const continuation: Json = block.kind === "thinking" && block.signature !== undefined ? { signature: block.signature }
              : block.kind === "redacted" ? { redactedData: block.redactedData } : {};
            sink.emit({ type: "part.end", partId: block.id, continuation });
          }
        }
      },
      checkpoint(finish) {
        if (finish.rawFinishReason !== "compaction" || duplicateCompaction || !compaction?.closed
          || !compaction.text.trim() || !compaction.signature?.trim())
          throw invalidCompactionOutput("Messages did not return one complete signed compaction block.", finish);
        return { kind: "native", protocol: "anthropic", payload: { signature: compaction.signature }, text: compaction.text };
      },
    };
  },
  headers(credential) {
    const headers = new Headers({ accept: "application/json", "anthropic-version": "2023-06-01" });
    if (credential.kind === "api_key") headers.set("x-api-key", credential.key);
    if (credential.kind === "oauth") headers.set("authorization", `Bearer ${credential.accessToken}`);
    return headers;
  },
};

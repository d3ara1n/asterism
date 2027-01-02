import { randomUUID } from "node:crypto";
import { z } from "zod";
import { jsonSchema, type NativeCheckpoint } from "@asterism-app/sdk/contracts";
import { compactionFailure, invalidCompactionOutput } from "../compaction.ts";
import { ModelFailure, type ResolvedInputPart } from "../contract.ts";
import { mappedEffort, type Body } from "../request-encoding.ts";
import { bearerHeaders, pickNative, type Finish, type LanguageModelProtocol, type ProtocolRequest, type StreamSink } from "./contract.ts";
import { freeformSchema, functionEncoding, functionInput, invalidResponse, record, tokenCount, ToolStream, usage } from "./stream.ts";

const nativeKeys = ["itemId", "reasoningEncryptedContent", "phase"] as const;
// A compacted window can contain retained messages, tool exchanges and provider extensions.
// Preserve every item and field; only the provider knows which ones its next request needs.
const windowItem = z.object({ type: z.string().min(1) }).catchall(jsonSchema).refine(item =>
  item.type !== "compaction" || (typeof item.encrypted_content === "string" && !!item.encrypted_content.trim()));
const checkpointPayload = z.object({ output: z.array(windowItem).min(1) });

/** Measure readable replay content once, without copying it into the displayed summary or counting wire metadata. */
function retainedCharacters(output: z.infer<typeof checkpointPayload>["output"]) {
  const length = (text: unknown) => typeof text === "string" ? [...text].length : 0;
  function content(value: unknown): number {
    if (Array.isArray(value)) return value.reduce((sum, part) => sum + content(part), 0);
    if (!value || typeof value !== "object") return length(value);
    return "text" in value ? length(value.text) : 0;
  }
  let total = 0;
  for (const item of output) {
    switch (item.type) {
      case "message": total += content(item.content); break;
      case "reasoning": total += content(item.content) || content(item.summary); break;
      case "function_call": total += length(item.name) + length(item.arguments); break;
      case "custom_tool_call": total += length(item.name) + length(item.input); break;
      case "function_call_output":
      case "custom_tool_call_output": total += content(item.output); break;
    }
  }
  return total;
}

function encodeCheckpoint(checkpoint: NativeCheckpoint) {
  const parsed = checkpointPayload.safeParse(checkpoint.payload);
  if (!parsed.success) throw compactionFailure("The Responses checkpoint is invalid.");
  return parsed.data.output;
}

function fields(request: ProtocolRequest) {
  const entries = request.compatibility;
  const reasoning = entries.value<{ content?: "array" | "object"; encryptedContent?: boolean; summary?: boolean;
    requireInputSummary?: boolean; preserveInputId?: boolean; requireInputStatus?: boolean }>("responsesReasoning") ?? {};
  return {
    systemRole: entries.value<{ role: "developer" | "system" }>("systemMessageInMessages")?.role,
    reasoningContent: reasoning.content ?? "array", encryptedContent: reasoning.encryptedContent ?? true,
    reasoningSummary: reasoning.summary ?? true, requireInputSummary: reasoning.requireInputSummary ?? false,
    preserveInputId: reasoning.preserveInputId ?? false, requireInputStatus: reasoning.requireInputStatus ?? false,
    adjacentToolResults: entries.has("responsesAdjacentToolResults"), omitStoredItems: entries.has("responsesOmitStoredItems"),
    omitPromptCacheKey: entries.has("responsesOmitPromptCacheKey"), wrapFreeform: entries.has("responsesWrapFreeformTools"),
  };
}

function media(part: ResolvedInputPart, index: number, tool: boolean): Body {
  if (part.kind === "text") return { type: "input_text", text: part.text };
  const data = Buffer.from(part.data.buffer, part.data.byteOffset, part.data.byteLength).toString("base64");
  const url = `data:${part.mediaType};base64,${data}`;
  if (part.mediaType.startsWith("image/")) return { type: "input_image", image_url: url };
  if (part.mediaType.startsWith("video/")) return { type: "input_video", video_url: url };
  if (!tool && ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave"].includes(part.mediaType))
    return { type: "input_audio", audio_url: url };
  const fallback = tool ? "data" : part.mediaType === "application/pdf" ? `part-${index}.pdf` : `part-${index}`;
  return { type: "input_file", filename: part.filename ?? fallback, file_data: url };
}

function encodeInput(request: ProtocolRequest, f: ReturnType<typeof fields>): Body[] {
  const input: (Body | Body[])[] = [];
  const customCalls = new Set<string>();
  const calls = new Map<string, Body[]>();
  const insert = (item: Body, callId?: string) => {
    if (callId && f.adjacentToolResults) {
      const pair = [item];
      calls.set(callId, pair);
      input.push(pair);
    } else input.push(item);
  };
  if (request.checkpoint) input.push(request.checkpoint);
  if (!request.compact && f.systemRole && request.instructions !== undefined) insert({ role: f.systemRole, content: request.instructions });
  for (const item of request.messages) {
    if (item.kind === "input" || item.kind === "context") {
      insert({ role: "user", content: item.parts.map((part, index) => media(part, index, false)) });
    } else if (item.kind === "output") {
      for (const part of item.parts) {
        const native = pickNative(part.continuation, nativeKeys);
        if (part.kind === "text") {
          insert({ role: "assistant", content: part.text,
            ...(!f.omitStoredItems && typeof native.itemId === "string" ? { id: native.itemId } : {}),
            ...(typeof native.phase === "string" ? { phase: native.phase } : {}) });
        } else if (part.kind === "thinking") {
          const encrypted = native.reasoningEncryptedContent;
          if (!part.text && !part.summary && typeof encrypted !== "string") continue;
          const reason: Body = { type: "reasoning" };
          if (typeof encrypted === "string") {
            reason.encrypted_content = encrypted;
            reason.summary = part.summary ? [{ type: "summary_text", text: part.summary }] : [];
          } else {
            if (part.text) {
              const content = { type: "reasoning_text", text: part.text };
              reason.content = f.reasoningContent === "object" ? content : [content];
            }
            if (part.summary) reason.summary = [{ type: "summary_text", text: part.summary }];
          }
          if (!f.omitStoredItems && (f.preserveInputId || typeof encrypted === "string") && typeof native.itemId === "string") reason.id = native.itemId;
          if (f.requireInputStatus) reason.status = "completed";
          if (f.requireInputSummary && reason.summary === undefined) reason.summary = [];
          insert(reason);
        } else {
          const common = { call_id: part.callId, name: part.name,
            ...(!f.omitStoredItems && typeof native.itemId === "string" ? { id: native.itemId } : {}) };
          if (part.input.kind === "freeform" && !f.wrapFreeform) {
            customCalls.add(part.callId);
            insert({ type: "custom_tool_call", ...common, input: part.input.text }, part.callId);
          } else insert({ type: "function_call", ...common, arguments: JSON.stringify(functionInput(part.input)) }, part.callId);
        }
      }
    } else if (item.kind === "result") {
      const content = item.parts.map((part, index) => media(part, index, true));
      const output = content.every(part => part.type === "input_text")
        ? content.map(part => part.text).join("\n") : content;
      const custom = customCalls.delete(item.callId);
      const result = { type: custom ? "custom_tool_call_output" : "function_call_output", call_id: item.callId,
        output: item.error && typeof output === "string" ? JSON.stringify({ error: output }) : output };
      if (f.adjacentToolResults) {
        const pair = calls.get(item.callId);
        if (!pair) throw new ModelFailure("protocol_encoding", "Cannot pair a Responses tool result without its call.");
        pair.push(result);
        calls.delete(item.callId);
      } else insert(result);
    }
  }
  return input.flat();
}

function standalone(base: string, request: ProtocolRequest) {
  const f = fields(request);
  const body: Body = { model: request.settings.model.modelId, input: encodeInput(request, f) };
  // Keep the live instructions outside the history the service can retain verbatim.
  if (request.instructions !== undefined) body.instructions = request.instructions;
  if (!f.omitPromptCacheKey && request.conversationId) body.prompt_cache_key = request.conversationId;
  return { url: `${base}/responses/compact`, body };
}

function encode(request: ProtocolRequest, body: Body) {
  const f = fields(request);
  body.store = false;
  body.input = encodeInput(request, f);
  if (request.maxOutputTokens !== undefined) body.max_output_tokens = request.maxOutputTokens;
  if (!f.systemRole && request.instructions !== undefined) body.instructions = request.instructions;
  if (!f.omitPromptCacheKey && (request.purpose === "probe" || request.conversationId))
    body.prompt_cache_key = request.purpose === "probe" ? randomUUID() : request.conversationId;
  if (request.purpose !== "probe" && request.settings.model.capabilities.reasoning) {
    if (f.encryptedContent) body.include = ["reasoning.encrypted_content"];
    const reasoning: Body = {};
    if (f.reasoningSummary) reasoning.summary = "auto";
    if (request.settings.thinking !== null) {
      const effort = mappedEffort(request.settings.thinking, request.compatibility);
      if (effort !== null) reasoning.effort = effort;
    }
    if (Object.keys(reasoning).length) body.reasoning = reasoning;
  }
  if (request.tools.length) body.tools = request.tools.map(tool =>
    tool.kind === "freeform" && !f.wrapFreeform
      ? { type: "custom", name: tool.name, description: tool.description }
      : { type: "function", name: tool.name, description: tool.description,
          parameters: tool.kind === "structured" ? tool.parameters : freeformSchema, strict: false });
}

type Active =
  | { kind: "thinking"; id: string; itemId: string; summaryIndex: number | null; hasSummary: boolean }
  | { kind: "message"; id: string; itemId: string; phase?: string; started: boolean }
  | { kind: "tool"; stream: ToolStream; itemId: string; callId: string; name: string; wireType: string; input?: string };

function decoder(request: ProtocolRequest, sink: StreamSink) {
  const active = new Map<number, Active>();
  const wrapped = request.compatibility.has("responsesWrapFreeformTools");
  let hasCalls = false;
  let refused = false;
  const indexOf = (event: Body) => {
    if (!Number.isInteger(event.output_index) || (event.output_index as number) < 0) invalidResponse("Invalid Responses output index.");
    return event.output_index as number;
  };
  const updateUsage = (response: Body) => {
    if (typeof response.id === "string") sink.identify(response.id);
    if (!response.usage || typeof response.usage !== "object" || Array.isArray(response.usage)) return;
    const u = response.usage as Body;
    const incoming = u.input_tokens_details as Body | undefined;
    const outgoing = u.output_tokens_details as Body | undefined;
    sink.received.usage = usage(tokenCount(u.input_tokens), tokenCount(u.output_tokens),
      { cacheRead: tokenCount(incoming?.cached_tokens), reasoning: tokenCount(outgoing?.reasoning_tokens) });
  };
  if (request.compact) {
    let window: z.infer<typeof checkpointPayload> | undefined;
    return {
      accept(response: Body) {
        updateUsage(response);
        if (response.object === "response.compaction") window = checkpointPayload.safeParse(response).data;
        sink.finish("stop");
      },
      checkpoint(finish: Finish): NativeCheckpoint {
        if (!window) throw invalidCompactionOutput("Responses did not return a usable compacted window.", finish);
        const characters = retainedCharacters(window.output);
        return { kind: "native", protocol: "openai-responses", payload: window,
          ...(characters && { retainedCharacters: characters }) };
      },
    };
  }
  const textStart = (entry: Extract<Active, { kind: "message" }>) => {
    if (!entry.started) {
      entry.started = true;
      sink.emit({ type: "part.start", part: { id: entry.id, kind: "text" } });
    }
  };
  return {
    accept(event: Body) {
      const type = event.type;
      if (type === "response.created" || type === "response.in_progress") {
        if (event.response) updateUsage(record(event.response));
      } else if (type === "response.output_item.added") {
        const item = record(event.item), index = indexOf(event);

        if (active.has(index)) invalidResponse("Duplicate Responses output item.");
        if (typeof item.id !== "string") invalidResponse("Responses output item has no ID.");
        if (item.type === "reasoning") {
          const id = `thinking:${item.id}`;
          active.set(index, { kind: "thinking", id, itemId: item.id, summaryIndex: null, hasSummary: false });
          sink.emit({ type: "part.start", part: { id, kind: "thinking" } });
        } else if (item.type === "message") {
          active.set(index, { kind: "message", id: `text:${item.id}`, itemId: item.id,
            ...(typeof item.phase === "string" ? { phase: item.phase } : {}), started: false });
        } else if (item.type === "function_call" || item.type === "custom_tool_call") {
          if (typeof item.call_id !== "string" || !item.call_id || typeof item.name !== "string" || !item.name) invalidResponse("Invalid Responses tool call.");
          hasCalls = true;
          const encoding = item.type === "custom_tool_call" ? "native-text" : wrapped ? functionEncoding(request.tools, item.name) : "structured";
          active.set(index, { kind: "tool", itemId: item.id, callId: item.call_id, name: item.name, wireType: item.type,
            stream: new ToolStream(sink, item.call_id, item.name, encoding) });
        } else throw new ModelFailure("unsupported_content", "The provider returned unsupported response content.", undefined, "model");
      } else if (type === "response.content_part.added") {
        const entry = active.get(indexOf(event));
        const part = record(event.part);
        if (entry?.kind === "thinking" && part.type === "reasoning_text") return;
        if (entry?.kind === "message" && (part.type === "output_text" || part.type === "refusal")) textStart(entry);
        else throw new ModelFailure("unsupported_content", "The provider returned unsupported response content.", undefined, "model");
      } else if (type === "response.output_text.delta" || type === "response.refusal.delta") {
        if (type === "response.refusal.delta") refused = true;
        const entry = active.get(indexOf(event));
        if (entry?.kind !== "message" || typeof event.delta !== "string") invalidResponse("Invalid Responses text delta.");
        textStart(entry);
        sink.sample("text", event.delta);
        sink.emit({ type: "part.delta", partId: entry.id, delta: event.delta });
      } else if (type === "response.reasoning_text.delta" || type === "response.reasoning_summary_text.delta") {
        const entry = active.get(indexOf(event));
        if (entry?.kind !== "thinking" || typeof event.delta !== "string" || typeof event.item_id !== "string")
          invalidResponse("Invalid Responses reasoning delta.");
        sink.sample("thinking", event.delta);
        const summary = type === "response.reasoning_summary_text.delta";
        if (summary) {
          const index = typeof event.summary_index === "number" ? event.summary_index : 0;
          if (entry.hasSummary && entry.summaryIndex !== index) sink.emit({ type: "part.delta", partId: entry.id, delta: "\n\n", channel: "summary" });
          entry.summaryIndex = index;
          entry.hasSummary ||= event.delta.length > 0;
        }
        sink.emit({ type: "part.delta", partId: entry.id, delta: event.delta, ...(summary ? { channel: "summary" as const } : {}) });
      } else if (type === "response.function_call_arguments.delta" || type === "response.custom_tool_call_input.delta") {
        const entry = active.get(indexOf(event));
        if (entry?.kind !== "tool" || typeof event.delta !== "string") invalidResponse("Invalid Responses tool delta.");
        entry.stream.delta(event.delta);
      } else if (type === "response.function_call_arguments.done" || type === "response.custom_tool_call_input.done") {
        const entry = active.get(indexOf(event));
        const input = type === "response.function_call_arguments.done" ? event.arguments : event.input;
        if (entry?.kind !== "tool" || typeof input !== "string") invalidResponse("Invalid Responses tool input.");
        if (event.name != null && event.name !== entry.name) invalidResponse("Responses tool call changed identity.");
        entry.input = input;
      } else if (type === "response.output_item.done") {
        const item = record(event.item), index = indexOf(event);
        const entry = active.get(index);
        // Some endpoints alias item IDs across deltas and completion. The output index binds the original item.
        if (!entry) invalidResponse("Responses ended an inactive item.");
        if (entry.kind !== "tool" && item.type !== (entry.kind === "thinking" ? "reasoning" : "message"))
          invalidResponse("Responses output changed kind.");
        if (entry.kind === "tool" && (entry.wireType !== item.type || (item.call_id != null && item.call_id !== entry.callId)
          || (item.name != null && item.name !== entry.name)))
          invalidResponse("Responses tool call changed identity.");
        if (entry.kind === "tool" && item.status != null && item.status !== "completed") {
          active.delete(index);
          sink.invalidTool("The provider did not complete the tool input.");
          return;
        }
        if (entry.kind === "thinking") {
          sink.emit({ type: "part.end", partId: entry.id, continuation: pickNative({
            itemId: entry.itemId, reasoningEncryptedContent: item.encrypted_content ?? undefined }, nativeKeys) });
        } else if (entry.kind === "message") {
          if (entry.started) sink.emit({ type: "part.end", partId: entry.id, continuation: pickNative({
            itemId: entry.itemId, phase: item.phase ?? entry.phase }, nativeKeys) });
        } else {
          const value = item.type === "custom_tool_call" ? item.input : item.arguments;
          if (value != null && typeof value !== "string") invalidResponse("Invalid final Responses tool arguments.");
          entry.stream.end(value ?? entry.input, { itemId: entry.itemId });
        }
        active.delete(index);
      } else if (type === "response.completed" || type === "response.incomplete" || type === "response.failed") {
        const response = record(event.response);
        updateUsage(response);
        if (type === "response.failed" || response.error != null || response.status === "failed") {
          const error = response.error && typeof response.error === "object" ? response.error as Body : {};
          const message = typeof error.message === "string" ? error.message : "Responses request failed.";
          throw new ModelFailure("provider_error", message, { message }, "model");
        }
        if (type === "response.incomplete" || response.status === "incomplete") {
          const detail = response.incomplete_details && typeof response.incomplete_details === "object" ? response.incomplete_details as Body : {};
          const raw = typeof detail.reason === "string" ? detail.reason : "incomplete";
          sink.finish(raw === "max_output_tokens" ? "length" : raw === "content_filter" ? "content-filter" : "other", raw);
        } else if (response.status != null && response.status !== "completed") sink.finish("interrupted");
        else {
          sink.finish(refused ? "content-filter" : hasCalls ? "tool-calls" : "stop");
          // Preserve the provider stop even when an announced message has not yet produced a public part.
          if (!refused && active.size) invalidResponse("Responses completed with unfinished output items.");
        }
      }
    },
  };
}

export const openaiResponses: LanguageModelProtocol = {
  id: "openai-responses",
  continuationFormat: "openai-responses/1",
  endpoint: base => base + "/responses",
  encode,
  decoder,
  probeSucceeded: body => body.error == null && (body.status == null || body.status === "completed") && Array.isArray(body.output),
  streamProbe: {
    required: credential => credential.kind === "oauth",
    response(event) {
      if (event.type === "response.failed" || event.type === "response.incomplete") invalidResponse("Inference failed.");
      if (event.type === "response.completed") return record(event.response);
    },
  },
  compaction: { encode: encodeCheckpoint, standalone },
  headers: bearerHeaders,
};

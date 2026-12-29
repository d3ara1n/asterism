import type { ChatReasoning, ChatRequest } from "../../shared/model-compatibility.ts";
import type { Compatibility } from "../compatibility.ts";
import { ModelFailure, normalFinish, type ResolvedInputPart } from "../contract.ts";
import { mappedEffort, type Body } from "../request-encoding.ts";
import { bearerHeaders, type LanguageModelProtocol, type ProtocolRequest, type StreamSink } from "./contract.ts";
import { chatParts } from "./openai-chat-files.ts";
import { encodeThinkingSwitch } from "./openai-chat-reasoning.ts";
import { freeformSchema, functionEncoding, functionInput, invalidResponse, record, tokenCount, ToolStream, usage } from "./stream.ts";

const reasoningFields = (settings: Compatibility) => settings.value<ChatReasoning>("chatReasoning") ?? {};

function messages(request: ProtocolRequest): Body[] {
  const settings = request.compatibility;
  const fields = reasoningFields(request.compatibility);
  const output: Body[] = [];
  const move = settings.has("toolFilesAsUserMessage");
  const attachments: ResolvedInputPart[] = [];
  const user = (parts: readonly ResolvedInputPart[]) => ({
    role: "user", content: parts.length === 1 && parts[0]?.kind === "text" ? parts[0].text : chatParts(parts, true),
  });
  const flush = () => {
    if (!attachments.length) return;
    output.push(user([{ kind: "text", text: "Files attached from the preceding tool results:" }, ...attachments]));
    attachments.length = 0;
  };
  if (request.instructions) output.push({ role: settings.value<ChatRequest>("chatRequest")?.systemRole ?? "system", content: request.instructions });
  for (const item of request.messages) {
    if (item.kind === "input" || item.kind === "context") {
      flush();
      output.push(user(item.parts));
    } else if (item.kind === "output") {
      const text = item.parts.filter(part => part.kind === "text").map(part => part.text).join("");
      const thought = fields.replay ? item.parts.filter(part => part.kind === "thinking").map(part => part.text).join("") : "";
      const calls = item.parts.filter(part => part.kind === "toolcall").map(part => ({
        id: part.callId, type: "function", function: { name: part.name, arguments: JSON.stringify(functionInput(part.input)) },
      }));
      if (!text && !thought && !calls.length) continue;
      flush();
      const message: Body = { role: "assistant", content: calls.length ? text || null : text };
      if (calls.length) message.tool_calls = calls;
      if (thought) message[fields.content ?? "reasoning_content"] = thought;
      output.push(message);
    } else if (item.kind === "result") {
      const files = item.parts.filter(part => part.kind === "file");
      let content: unknown;
      if (files.length && !move) content = chatParts(item.parts);
      else {
        const lines: string[] = [];
        for (const [index, part] of item.parts.entries()) {
          if (part.kind === "file" || (part.fileLabel && item.parts[index + 1]?.kind === "file")) attachments.push(part);
          else lines.push(part.text);
        }
        const notice = files.length ? `[${files.length} file(s) attached in the following user message: ${files.map(file => file.filename ?? file.mediaType).join(", ")}]` : "";
        const value = [lines.join("\n"), notice].filter(Boolean).join("\n");
        content = item.error ? JSON.stringify({ error: value }) : value;
      }
      output.push({ role: "tool", tool_call_id: item.callId, content });
    }
  }
  flush();
  return output;
}

type PendingCall = { id?: string; name?: string; pending: string; stream?: ToolStream };

function chatDecoder(request: ProtocolRequest, sink: StreamSink) {
  const field = reasoningFields(request.compatibility).content;
  const calls = new Map<number, PendingCall>();
  let active: { kind: "text" | "thinking"; id: string } | undefined;
  let nextId = 0;
  let refused = false;
  let finished = false;
  const close = () => {
    if (active) sink.emit({ type: "part.end", partId: active.id, continuation: {} });
    active = undefined;
  };
  const text = (kind: "text" | "thinking", value: unknown) => {
    if (value == null) return;
    if (typeof value !== "string") invalidResponse(`Expected Chat ${kind} text.`);
    if (!value) return;
    if (active?.kind !== kind) {
      close();
      active = { kind, id: `${kind}:chat-${nextId++}` };
      sink.emit({ type: "part.start", part: { id: active.id, kind } });
    }
    sink.sample(kind, value);
    sink.emit({ type: "part.delta", partId: active.id, delta: value });
  };
  const toolDelta = (value: unknown) => {
    const part = record(value);
    if (!Number.isSafeInteger(part.index) || (part.index as number) < 0) invalidResponse("Expected a Chat tool call index.");
    const index = part.index as number;
    const call = calls.get(index) ?? { pending: "" };
    calls.set(index, call);
    if (part.type != null && part.type !== "function") invalidResponse("Unsupported Chat tool call type.");
    if (part.id != null) {
      if (typeof part.id !== "string" || !part.id || (call.id && call.id !== part.id)) invalidResponse("Invalid Chat tool call ID.");
      call.id = part.id;
    }
    if (part.function != null) {
      const fn = record(part.function);
      if (fn.name != null) {
        if (typeof fn.name !== "string" || !fn.name || (call.name && call.name !== fn.name)) invalidResponse("Invalid Chat tool name.");
        call.name = fn.name;
      }
      if (fn.arguments != null) {
        if (typeof fn.arguments !== "string") invalidResponse("Expected Chat tool arguments text.");
        if (call.stream) call.stream.delta(fn.arguments);
        else call.pending += fn.arguments;
      }
    }
    if (!call.stream && call.id && call.name) {
      call.stream = new ToolStream(sink, call.id, call.name, functionEncoding(request.tools, call.name));
      if (call.pending) call.stream.delta(call.pending);
      call.pending = "";
    }
  };
  return {
    accept(event: Body) {
      if (typeof event.id === "string" && event.id) sink.identify(event.id);
      if (event.usage != null) {
        const u = record(event.usage);
        const input = tokenCount(u.prompt_tokens), output = tokenCount(u.completion_tokens);
        const inDetails = u.prompt_tokens_details == null ? {} : record(u.prompt_tokens_details);
        const outDetails = u.completion_tokens_details == null ? {} : record(u.completion_tokens_details);
        sink.received.usage = usage(input, output, { cacheRead: tokenCount(inDetails.cached_tokens),
          cacheWrite: tokenCount(inDetails.cache_write_tokens), reasoning: tokenCount(outDetails.reasoning_tokens) });
      }
      if (!Array.isArray(event.choices)) invalidResponse("Expected Chat choices.");
      // One response follows candidate zero, not the first entry of each independently batched chunk.
      const choice = event.choices.map(record).find(item => (item.index ?? 0) === 0);
      if (!choice) return;
      if (finished) invalidResponse("Chat output received after finish.");
      if (choice.delta != null) {
        const delta = record(choice.delta);
        if (field) text("thinking", delta[field]);
        text("text", delta.content);
        if (delta.refusal != null) {
          if (typeof delta.refusal !== "string") invalidResponse("Expected Chat refusal text.");
          if (delta.refusal) refused = true;
          text("text", delta.refusal);
        }
        if (delta.function_call != null)
          throw new ModelFailure("unsupported_content", "Chat function calls without tool call IDs cannot be paired.", undefined, "model");
        if (delta.tool_calls != null) {
          if (!Array.isArray(delta.tool_calls)) invalidResponse("Expected Chat tool calls.");
          if (delta.tool_calls.length) close();
          for (const part of delta.tool_calls) toolDelta(part);
        }
      }
      if (choice.finish_reason != null) {
        if (typeof choice.finish_reason !== "string") invalidResponse("Invalid Chat finish reason.");
        close();
        const raw = choice.finish_reason;
        const reason = raw === "stop" ? (refused ? "content-filter" : "stop")
          : raw === "length" ? "length" : raw === "content_filter" ? "content-filter"
          : raw === "tool_calls" ? "tool-calls" : "other";
        if (normalFinish(reason)) {
          for (const call of calls.values()) {
            if (!call.stream) invalidResponse("Incomplete Chat tool call identity.");
            call.stream.end();
          }
        }
        sink.finish(reason, raw);
        finished = true;
      }
    },
  };
}

export const openaiChat: LanguageModelProtocol = {
  id: "openai-chat",
  continuationFormat: "openai-chat/1",
  endpoint: base => base + "/chat/completions",
  encode(request, body) {
    const settings = request.compatibility;
    const fields = reasoningFields(request.compatibility);
    const config = settings.value<ChatRequest>("chatRequest");
    body.messages = messages(request);
    if (request.stream) body.stream_options = { include_usage: true };
    if (request.maxOutputTokens !== undefined) body[config?.maxTokensField ?? "max_tokens"] = request.maxOutputTokens;
    if (request.tools.length) body.tools = request.tools.map(tool => ({
      type: "function", function: { name: tool.name, description: tool.description,
        parameters: tool.kind === "freeform" ? freeformSchema : tool.parameters },
    }));
    const level = request.settings.thinking;
    if (level !== null) {
      const control = fields.control ?? "reasoning_effort";
      if (control === "reasoning_effort") {
        const effort = mappedEffort(level, settings);
        if (effort !== null) body.reasoning_effort = effort;
      } else encodeThinkingSwitch(body, control, level !== "off");
    }
  },
  decoder: chatDecoder,
  probeSucceeded(body) {
    if (body.error != null || !Array.isArray(body.choices) || !body.choices.length) return false;
    const choice = body.choices[0];
    if (!choice || typeof choice !== "object" || Array.isArray(choice)) return false;
    const message = (choice as Body).message;
    return !!message && typeof message === "object" && !Array.isArray(message) && (message as Body).role === "assistant";
  },
  headers: bearerHeaders,
};

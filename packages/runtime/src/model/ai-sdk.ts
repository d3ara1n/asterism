import type { ModelCredential } from "@asterism-app/sdk/contracts";
import { jsonSchema as sdkJsonSchema, streamText, tool,
  type ModelMessage, type ToolResultPart, type ToolSet, type LanguageModel } from "ai";
import { z } from "zod";
import { jsonSchema, type Json, type ModelSettings } from "../shared/model.ts";
import { ModelFailure, type ModelAdapter, type ModelEvent, type ModelInput, type ResolvedInputPart, type PreparedModel, type ModelValidationInput } from "./contract.ts";
import { createProviderModel, validateProviderTransport } from "./provider.ts";
import { projectSystemPrompt } from "./system-prompt.ts";
import { requestOptions } from "./request-options.ts";
import { projectHistory } from "./projection.ts";
import { languageModelProtocol, type LanguageModelProtocol } from "./protocols/index.ts";
import { validateRequestIdentity } from "./request-identity.ts";
import { measureModel, RequestTimer } from "./request-timing.ts";
import { describeError, type ModelResponse, type ToolCallInput } from "@asterism-app/sdk/contracts";
import { compactionFailure } from "./compaction.ts";
import { ResponsesSockets } from "./protocols/responses-websocket.ts";
import { providerFailure } from "./provider-failure.ts";

function json(value: unknown): Json { return jsonSchema.parse(JSON.parse(JSON.stringify(value))); }
function nativePrefix(input: ModelValidationInput): ModelMessage[] {
  const protocol = languageModelProtocol(input.settings.provider.protocol);
  if (!input.compact && !input.checkpoint) return [];
  if (!protocol.compaction) throw compactionFailure("This protocol does not support native compaction.");
  if (!input.checkpoint) return [];
  if (input.checkpoint.protocol !== protocol.id) throw compactionFailure("The native checkpoint belongs to another protocol.");
  return [protocol.compaction.replay(input.checkpoint)];
}

export function sdkMessages(input: ModelInput): ModelMessage[] {
  const messages = nativePrefix(input);
  const protocol = languageModelProtocol(input.settings.provider.protocol);
  const nativeFreeformTool = protocol.nativeFreeformTool?.(input.settings);
  const filesInUserMessage = protocol.toolResultFiles(input.settings) === "user-message";
  const attachments: Extract<ResolvedInputPart, { kind: "file" }>[] = [];
  /** Files from the same batch merge into the subsequent user message when the protocol selects that representation. */
  const flushAttachments = () => {
    if (!attachments.length) return;
    messages.push({ role: "user", content: [{ type: "text", text: "Files attached from the preceding tool results:" },
      ...attachments.map(file => ({ type: "file" as const, data: file.data, mediaType: file.mediaType, ...(file.filename ? { filename: file.filename } : {}) }))] });
    attachments.length = 0;
  };
  for (const item of projectHistory(input)) {
    if (item.kind !== "result") flushAttachments();
    if (item.kind === "input" || item.kind === "context") messages.push({ role: "user", content: item.parts.map(part =>
      part.kind === "text" ? { type: "text" as const, text: part.text }
        // All modalities use AI SDK file parts with mediaType as the encoding tag; server feedback determines endpoint acceptance.
        : { type: "file" as const, data: part.data, mediaType: part.mediaType, ...(part.filename ? { filename: part.filename } : {}) }) });
    if (item.kind === "output") {
      const parts = item.parts;
      if (parts.length) messages.push({ role: "assistant", content: parts.map(p => {
        // Projection has restored continuation through the target protocol's allowlist.
        const providerOptions = protocol.replay(p, p.continuation as Record<string, Json>, input.settings);
        if (p.kind !== "toolcall") return { type: p.kind === "text" ? "text" as const : "reasoning" as const, text: p.text, providerOptions };
        const toolInput = p.input.kind === "structured" ? p.input.value
          : nativeFreeformTool ? p.input.text : { input: p.input.text };
        return { type: "tool-call" as const, toolCallId: p.callId, toolName: p.name, input: toolInput, providerOptions };
      }) });
    }
    if (item.kind === "result") {
      const files = item.parts.filter(part => part.kind === "file");
      const text = item.parts.flatMap(part => part.kind === "text" ? [part.text] : []).join("\n");
      // Serialize text once; the user-message representation keeps a reference in the tool result.
      let output: ToolResultPart["output"];
      if (!files.length || filesInUserMessage) {
        const notice = files.length ? `[${files.length} file(s) attached in the following user message: ${files.map(file => file.filename ?? file.mediaType).join(", ")}]` : "";
        const value = [text, notice].filter(Boolean).join("\n");
        output = item.error ? { type: "error-text", value } : { type: "text", value };
        attachments.push(...files);
      } else output = { type: "content", value: item.parts.map(part => part.kind === "text" ? { type: "text" as const, text: part.text }
        : { type: "file" as const, data: { type: "data" as const, data: part.data }, mediaType: part.mediaType, ...(part.filename ? { filename: part.filename } : {}) }) };
      const part = { type: "tool-result" as const, toolCallId: item.callId, toolName: item.name, output };
      const previous = messages.at(-1);
      if (previous?.role === "tool") previous.content.push(part);
      else messages.push({ role: "tool", content: [part] });
    }
  }
  flushAttachments();
  return messages;
}
const freeformEnvelope = z.strictObject({ input: z.string() });

type WireInput = "structured" | "native-text" | "text-envelope";

function toolCallInput(wire: WireInput, value: unknown): ToolCallInput {
  switch (wire) {
    case "structured": return { kind: "structured", value: json(value) };
    case "native-text":
      if (typeof value === "string") return { kind: "freeform", text: value };
      break;
    case "text-envelope": {
      const envelope = freeformEnvelope.safeParse(value);
      if (envelope.success) return { kind: "freeform", text: envelope.data.input };
      break;
    }
  }
  throw new ModelFailure("invalid_tool_input", "The provider returned invalid freeform tool input.", undefined, "model");
}

type RequestTools = { tools: ToolSet; textEnvelopes: ReadonlySet<string> };

function requestTools(input: ModelInput, protocol: LanguageModelProtocol): RequestTools {
  const nativeFreeformTool = protocol.nativeFreeformTool?.(input.settings);
  const textEnvelopes = new Set<string>();
  const tools: ToolSet = Object.fromEntries(input.tools.map(declaration => {
    if (declaration.kind === "structured") return [declaration.name, tool({
      description: declaration.description, inputSchema: sdkJsonSchema(declaration.parameters as Record<string, unknown>),
    })];
    if (nativeFreeformTool) return [declaration.name, nativeFreeformTool(declaration)];
    textEnvelopes.add(declaration.name);
    return [declaration.name, tool({ description: declaration.description, inputSchema: freeformEnvelope })];
  }));
  return { tools, textEnvelopes };
}

export class AiSdkAdapter implements ModelAdapter {
  constructor(private readonly readCredential: (providerId: string) => Promise<ModelCredential | null>,
    private readonly languageModelFactory?: (input: ModelInput, credential: ModelCredential) => Exclude<LanguageModel, string>,
    private readonly transport: typeof fetch = fetch, private readonly sockets = new ResponsesSockets()) {}
  format(settings: ModelSettings): string {
    return languageModelProtocol(settings.provider.protocol).continuationFormat;
  }
  validate(input: ModelValidationInput): void {
    nativePrefix(input);
    this.validateSettings(input);
  }
  private validateSettings(input: ModelValidationInput): void {
    validateProviderTransport(input.settings.provider);
    validateRequestIdentity(input.settings, input);
    requestOptions(input.settings.provider, input.settings.model, {
      purpose: "execution", thinking: input.settings.thinking, compact: input.compact, maxOutputTokens: input.maxOutputTokens, conversationId: input.conversationId,
    });
  }
  prepare(input: ModelInput): PreparedModel {
    // Capture top-level request identity so waiting for credentials cannot observe values later replaced by the caller.
    input = { ...input };
    this.validateSettings(input);
    const messages = sdkMessages(input);
    const system = projectSystemPrompt(input.system);
    const options = requestOptions(input.settings.provider, input.settings.model, {
      purpose: "execution", thinking: input.settings.thinking, compact: input.compact, system, maxOutputTokens: input.maxOutputTokens, conversationId: input.conversationId,
    });
    const protocol = languageModelProtocol(input.settings.provider.protocol);
    const tools = requestTools(input, protocol);
    return { stream: signal => this.stream(input, messages, tools, options, protocol, signal) };
  }
  private async *stream(input: ModelInput, messages: ModelMessage[], tools: RequestTools,
    options: ReturnType<typeof requestOptions>, protocol: LanguageModelProtocol, signal: AbortSignal): AsyncIterable<ModelEvent> {
    const { provider, model } = input.settings;
    const credential = provider.auth === "none" ? { kind: "none" } as const : await this.readCredential(provider.id);
    if (!credential) throw new ModelFailure("missing_credential", "Provider credentials are unavailable.");
    const controller = new AbortController();
    const streamSignal = AbortSignal.any([signal, controller.signal]);
    let responseMetadata: ModelResponse | null = null;
    let readFailure: { error: unknown } | undefined;
    // The SDK may consume the first SSE error before doStream returns; retain the received prefix and release it on first-block delivery.
    let capturePrefix = true, responsePrefix = "";
    const decoder = new TextDecoder();
    const transport: typeof fetch = async (url, init) => {
      let response: Response;
      const websocket = provider.protocol === "openai-responses" && provider.transport === "websocket-preferred"
        ? this.sockets.stream(input, url, init, streamSignal, timing) : undefined;
      try {
        response = websocket ? new Response(websocket, { headers: { "content-type": "text/event-stream" } })
          : await this.transport(url, init);
      } catch (error) { throw providerFailure(error, { upstream: true }); }
      if (!websocket) responseMetadata = {
        connection: { id: provider.id }, endpoint: provider.baseUrl, model: model.modelId,
        status: response.status, receivedAt: Date.now(), headers: Object.fromEntries(response.headers),
      };
      if (response.body && response.headers.get("content-type")?.includes("text/event-stream")) {
        const reader = response.body.getReader();
        return new Response(new ReadableStream<Uint8Array>({
          async pull(output) {
            const { done, value } = await reader.read().catch((error: unknown) => {
              // Preserve the original cause so the classifier can recognize it through any SDK wrapper.
              readFailure = { error };
              throw error;
            });
            if (done) {
              if (capturePrefix) responsePrefix += decoder.decode();
              output.close();
            } else {
              if (capturePrefix) responsePrefix += decoder.decode(value, { stream: true });
              output.enqueue(value);
            }
          },
          cancel: reason => reader.cancel(reason),
        }), { status: response.status, statusText: response.statusText, headers: response.headers });
      }
      return response;
    };
    const languageModel = this.languageModelFactory?.(input, credential) ?? createProviderModel(provider, model, credential, transport, input);
    signal.throwIfAborted();
    const timing = new RequestTimer();
    const measured = measureModel(languageModel, protocol, timing);
    const classifyFailure = (error: unknown, upstream = false) => {
      if (readFailure?.error instanceof ModelFailure) return readFailure.error;
      if (input.checkpoint && protocol.compaction?.rejectsCheckpoint?.(error))
        return compactionFailure("The provider rejected the native checkpoint.", describeError(error));
      return providerFailure(error, { upstream, httpStatus: responseMetadata?.status, readFailure });
    };
    const cancelled = () => { timing.end("cancelled"); };
    signal.addEventListener("abort", cancelled, { once: true });
    try {
      for await (const event of this.decode(measured, messages, tools, options, protocol, streamSignal, classifyFailure, input.compact)) {
        capturePrefix = false; responsePrefix = "";
        yield event.type === "finish" ? { ...event, response: responseMetadata } : event;
      }
    } catch (error) {
      // Model termination may precede connection close or user cancellation; acquired metering must still be delivered.
      if (measured.completion) yield { ...measured.completion, response: responseMetadata };
      // An asynchronous transport callback assigns the response; narrow to the actual value obtained after the callback.
      const received = responseMetadata as ModelResponse | null;
      const failure = classifyFailure(error);
      failure.details ??= describeError(error);
      if (responsePrefix) failure.details.rawResponse = responsePrefix;
      if (received) {
        failure.details = { ...failure.details,
          httpStatus: received.status,
          responseHeaders: failure.details.responseHeaders
            ?? describeError({ message: "", responseHeaders: received.headers }).responseHeaders! };
      }
      failure.response = responseMetadata;
      failure.usage = measured.usage;
      failure.providerResponseId = measured.responseId;
      if (!measured.completion) failure.timing = timing.end(signal.aborted ? "cancelled" : "failed");
      throw failure;
    } finally {
      capturePrefix = false;
      signal.removeEventListener("abort", cancelled);
      controller.abort();
    }
  }
  private async *decode(measured: ReturnType<typeof measureModel>, messages: ModelMessage[], { tools, textEnvelopes }: RequestTools,
    options: ReturnType<typeof requestOptions>, protocol: LanguageModelProtocol,
    signal: AbortSignal, classifyFailure: (error: unknown, upstream: boolean) => ModelFailure, compact?: boolean): AsyncIterable<ModelEvent> {
    const result = streamText({ model: measured.model, messages, tools,
      ...options, abortSignal: signal,
      include: { rawChunks: true },
      // The SDK does not execute tools; return single-step results to the Asterism loop without execute in tool registrations.
      onError: () => {},
      onWarning: () => {},
    });
    // Use the SDK's consuming branch to receive continuously so waiting for caller progress handling does not slow sampling.
    void result.consumeStream();
    const calls = new Map<string, WireInput>();
    const startCall = (callId: string, name: string, wire: WireInput): ModelEvent => {
      calls.set(callId, wire);
      return { type: "part.start", part: { id: `tool:${callId}`, kind: "toolcall", callId, name, inputKind: wire === "structured" ? "structured" : "freeform" } };
    };
    const functionInput = (name: string): WireInput => textEnvelopes.has(name) ? "text-envelope" : "structured";
    const compaction = compact ? protocol.compaction?.decoder() : undefined;
    const decodeRaw = compaction ? undefined : protocol.decoder?.();
    const continuations = new Map<string, Record<string, Json>>();
    const collectContinuation = (id: string, metadata: unknown) => {
      const accumulated = { ...continuations.get(id), ...protocol.capture(metadata) };
      continuations.set(id, accumulated);
      return accumulated;
    };
    const rejectedBySdk = new Set<string>();
    let rawFailure: string | undefined;
    for await (const event of result.stream) {
      signal.throwIfAborted();
      if (compaction && event.type !== "error" && event.type !== "abort" && event.type !== "raw") {
        compaction.observe(event);
        continue;
      }
      switch (event.type) {
        case "text-start": case "reasoning-start": {
          if (event.type === "reasoning-start" && !protocol.sdkReasoning) break;
          const kind = event.type === "text-start" ? "text" : "thinking";
          const id = `${kind}:${event.id}`;
          collectContinuation(id, event.providerMetadata);
          yield { type: "part.start", part: { id, kind } };
          break;
        }
        case "raw": {
          if (!event.rawValue || typeof event.rawValue !== "object") break;
          const raw = event.rawValue as Record<string, unknown>;
          if (raw.type === "error" || raw.error != null || protocol.failureEvent?.(raw))
            rawFailure = JSON.stringify(raw);
          if (decodeRaw) yield* decodeRaw(raw);
          break;
        }
        case "text-delta": case "reasoning-delta": {
          if (event.type === "reasoning-delta" && !protocol.sdkReasoning) break;
          const partId = `${event.type === "text-delta" ? "text" : "thinking"}:${event.id}`;
          collectContinuation(partId, event.providerMetadata);
          yield { type: "part.delta", partId, delta: event.text };
          break;
        }
        case "text-end": case "reasoning-end": {
          if (event.type === "reasoning-end" && !protocol.sdkReasoning) break;
          const partId = `${event.type === "text-end" ? "text" : "thinking"}:${event.id}`;
          const metadata = collectContinuation(partId, event.providerMetadata);
          yield { type: "part.end", partId, continuation: metadata };
          continuations.delete(partId);
          break;
        }
        case "tool-input-start": {
          if (event.providerExecuted) throw new ModelFailure("server_tool", "Provider-executed tools are not supported.");
          const wire = event.inputEncoding === "text" ? "native-text" : functionInput(event.toolName);
          yield startCall(event.id, event.toolName, wire);
          break;
        }
        case "tool-input-delta":
          // The SDK forwards native text deltas unchanged. A JSON envelope is not a public freeform draft.
          if (calls.get(event.id) !== "text-envelope") yield { type: "part.delta", partId: `tool:${event.id}`, delta: event.delta };
          break;
        case "tool-call": {
          if (event.providerExecuted) throw new ModelFailure("invalid_tool_call", "Provider-executed tools are not supported.");
          if (event.invalid) rejectedBySdk.add(event.toolCallId);
          const wire = calls.get(event.toolCallId) ?? functionInput(event.toolName);
          if (!calls.has(event.toolCallId)) yield startCall(event.toolCallId, event.toolName, wire);
          const input = toolCallInput(wire, event.input);
          const partId = `tool:${event.toolCallId}`;
          if (wire === "text-envelope" && input.kind === "freeform" && input.text) yield { type: "part.delta", partId, delta: input.text };
          yield { type: "part.end", partId, input, continuation: protocol.capture(event.providerMetadata) };
          break;
        }
        case "error":
          // Server and transport errors retain raw diagnostics separately from the failure summary.
          {
            const failure = classifyFailure(event.error, rawFailure !== undefined);
            failure.details ??= describeError(event.error);
            if (rawFailure !== undefined) failure.details.rawEvent = rawFailure;
            throw failure;
          }
        case "abort": throw new ModelFailure("cancelled", "The provider stream was cancelled.");
        case "tool-error":
          // The SDK synthesizes results for parsing/catalog errors; Asterism records formal rejections without saving SDK error objects.
          if (!event.providerExecuted && rejectedBySdk.has(event.toolCallId)) break;
          throw new ModelFailure("unsupported_content", "The provider returned an unexpected tool result.");
        // custom is provider extension metadata, such as early Anthropic message_start usage, rather than body content;
        // the protocol meter collects usage and protocol capture filters continuation data through an allowlist, so no handling is needed here.
        case "custom": break;
        case "file": case "reasoning-file": case "tool-result":
          throw new ModelFailure("unsupported_content", "The provider returned unsupported response content.");
        case "finish": break;
      }
    }
    // Received terminal state must be delivered; ResponseBuffer retains metering before rejecting blocks that remain unclosed.
    if (!measured.completion) throw new ModelFailure("interrupted", "The provider stream ended without a finish event.", undefined, "model");
    if (compaction) yield { type: "compaction", checkpoint: compaction.finish(measured.completion) };
    yield measured.completion;
  }
}

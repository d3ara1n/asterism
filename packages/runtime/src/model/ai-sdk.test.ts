import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocketServer } from "ws";
import { ResponsesSockets } from "./protocols/responses-websocket.ts";
import { thinkingLevels } from "@asterism-app/sdk/contracts";
import { describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { AiSdkAdapter, sdkMessages } from "./ai-sdk.ts";
import { modelScope } from "../shared/model.ts";
import { ModelFailure, type ModelInput, type ModelEvent } from "./contract.ts";
import { createProviderModel } from "./provider.ts";
import { projectSystemPrompt } from "./system-prompt.ts";

const input: ModelInput = {
  settings: { provider: { id: "p", name: "Provider", enabled: true, baseUrl: "https://example.invalid", protocol: "anthropic", auth: "api_key", transport: "http", compaction: "summary", compatibility: [] },
    model: { name: "Model", modelId: "test", providerId: "p", enabled: true, contextWindow: null, cost: null, compatibility: [],
      capabilities: { reasoning: true, tools: true, thinkingLevels: [...thinkingLevels] }, generation: { temperature: 0.2, topP: null, maxOutputTokens: 1000 } }, thinking: "low" },
  system: { blocks: [{ id: "test", text: "System" }] }, messages: [{ kind: "input", parts: [{ kind: "text", text: "Read" }] }],
  tools: [{ name: "read", description: "Read", kind: "structured", parameters: { type: "object", properties: { resource_id: { type: "string" } }, required: ["resource_id"] } }],
};
async function consume(events: AsyncIterable<ModelEvent>) { for await (const _event of events) { /* Consume through terminal state or error. */ } }
const transportInput: ModelInput = { ...input, settings: { ...input.settings, thinking: "off" } };

describe("AI SDK adaptation contract", () => {
  // Upstream HTTP rejections remain retryable regardless of status because intermediaries can rewrite upstream errors.
  it.each([401, 402, 408, 409, 429, 500, 501])("HTTP %i preserves the upstream error and marks it retryable", async status => {
    const body = '{"type":"error","error":{"type":"upstream_error","message":"Original provider message","request_id":"req-1","extra":{"limit":12}}}';
    const response = new Response(body, {
      status, headers: { "content-type": "application/json", "X-Request-Id": "req-1" },
    });
    const transport = vi.fn<typeof fetch>(async () => response);
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, transport);
    const failure = await consume(adapter.prepare(transportInput).stream(new AbortController().signal)).catch(error => error);
    expect(failure).toBeInstanceOf(ModelFailure);
    expect(failure.response).toMatchObject({ connection: { id: "p" }, endpoint: input.settings.provider.baseUrl,
      model: "test", status, headers: { "x-request-id": "req-1" } });
    expect(failure).toMatchObject({ origin: "model", retryable: true, message: "Original provider message", details: {
      message: "Original provider message", statusCode: status, httpStatus: status, responseBody: body,
      responseHeaders: { "x-request-id": "req-1" },
    } });
    expect(JSON.stringify(failure.details)).not.toContain("synthetic-key");
    expect(failure.details).not.toHaveProperty("requestBodyValues");
    expect(failure.response.headers).not.toHaveProperty("x-api-key");
    expect(transport).toHaveBeenCalledTimes(1);
  });
  // Proxy gateways may return HTML directly; preserve the complete body even when it is not JSON.
  it("preserves response bodies for non-JSON HTTP errors", async () => {
    const body = "<html><body>upstream unavailable</body></html>";
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, async () => new Response(body, { status: 502 }));
    await expect(consume(adapter.prepare(transportInput).stream(new AbortController().signal)))
      .rejects.toMatchObject({ retryable: true, details: { statusCode: 502, httpStatus: 502, responseBody: body } });
  });
  // Malformed upstream response data belongs to the model boundary and remains eligible for bounded retry.
  it.each(["not JSON", '{"choices":"invalid"}'])("invalid upstream response data is classified at the provider boundary: %s", async chunk => {
    const current = structuredClone(transportInput);
    current.settings.provider.protocol = "openai-chat";
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, async () => new Response(
      `data: ${chunk}\n\n`, { headers: { "content-type": "text/event-stream" } }));
    const failure = await consume(adapter.prepare(current).stream(new AbortController().signal)).catch(error => error);
    expect(failure).toMatchObject({ origin: "model", retryable: true, code: "response_parsing",
      message: "Model response parsing failed.", details: { httpStatus: 200 } });
    // Received data and validation issues remain diagnostic text instead of being copied into the failure summary.
    expect(failure.details.message).not.toBe(failure.message);
    expect(failure.details.rawResponse).toContain(chunk);
  });
  it("message-less SDK errors get a processing summary without serializing their data into it", async () => {
    const raw = { code: "adapter_failure", diagnostic: { value: [1, 2, 3] } };
    const model = new MockLanguageModelV4({ doStream: async () => { throw raw; } });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "credential" }), () => model);
    await expect(consume(adapter.prepare(input).stream(new AbortController().signal)))
      .rejects.toMatchObject({ message: "Model processing failed.", details: { data: JSON.stringify(raw) } });
  });
  // The Anthropic SDK consumes the first error in doStream and trims fields; the transport prefix retains data actually received.
  it("preserves the original response when the first SSE event fails and distinguishes actual HTTP from SDK-inferred status", async () => {
    const raw = 'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Server busy","extra":{"retry_after":5}}}\n\n';
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, async () =>
      new Response(raw, { headers: { "content-type": "text/event-stream" } }));
    await expect(consume(adapter.prepare(transportInput).stream(new AbortController().signal)))
      .rejects.toMatchObject({ retryable: true, details: { message: "Server busy", statusCode: 529, httpStatus: 200, rawResponse: raw } });
  });
  // SSE may report errors after HTTP 200; SDK decoding trims unknown fields, so raw error remains authoritative.
  it.each([
    { type: "overloaded_error", statusCode: 529 },
    { type: "authentication_error", statusCode: 401 },
    { type: "unrecognized_error", statusCode: undefined },
  ])("stream $type preserves the provider error status and marks it retryable", async ({ type, statusCode }) => {
    const raw = { type: "error", error: { type, message: "Upstream error", extra: { request_id: "provider-1" } } };
    const start = { type: "message_start", message: { id: "m1", type: "message", role: "assistant", model: "test",
      content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2, output_tokens: 0 } } };
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, async () => new Response(
      `event: message_start\ndata: ${JSON.stringify(start)}\n\nevent: error\ndata: ${JSON.stringify(raw)}\n\n`,
      { headers: { "content-type": "text/event-stream", "x-request-id": "stream-1" } }));
    const failure = await consume(adapter.prepare(transportInput).stream(new AbortController().signal)).catch(error => error);
    expect(failure).toMatchObject({ origin: "model", retryable: true, details: {
      httpStatus: 200, rawEvent: JSON.stringify(raw), responseHeaders: { "x-request-id": "stream-1" },
    } });
    expect(failure.details.statusCode).toBe(statusCode);
  });

  it.each(["UND_ERR_SOCKET", "ECONNRESET", "UNKNOWN_IO_ERROR"])(
    "classifies an HTTP 200 stream read failure as retryable: %s", async code => {
      const current = structuredClone(transportInput);
      current.settings.provider.protocol = "openai-chat";
      const raw = ": PING\n\n: PING\n\n";
      const cause = Object.assign(new Error("other side closed"), { code });
      const interrupted = new TypeError("terminated", { cause });
      const transport = vi.fn<typeof fetch>(async () => {
        let sent = false;
        const body = new ReadableStream<Uint8Array>({ pull(controller) {
          if (sent) controller.error(interrupted);
          else { sent = true; controller.enqueue(new TextEncoder().encode(raw)); }
        } });
        return new Response(body, { headers: { "content-type": "text/event-stream" } });
      });
      const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, transport);
      await expect(consume(adapter.prepare(current).stream(new AbortController().signal)))
        .rejects.toMatchObject({ origin: "model", code: "provider_error", retryable: true, details: {
          httpStatus: 200, rawResponse: raw,
          causes: [expect.objectContaining({ message: "terminated", causes: [expect.objectContaining({ code })] })],
        } });
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );

  it("classifies a stream connection reset after partial model output as retryable", async () => {
    const current = structuredClone(transportInput);
    current.settings.provider.protocol = "openai-chat";
    const interrupted = Object.assign(new Error("connection reset"), { code: "ECONNRESET" });
    let disconnect!: () => void;
    const chunk = { id: "response-1", object: "chat.completion.chunk", created: 1, model: "test",
      choices: [{ index: 0, delta: { role: "assistant", content: "Partial text" }, finish_reason: null }] };
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        disconnect = () => controller.error(interrupted);
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
      },
    });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, async () =>
      new Response(body, { headers: { "content-type": "text/event-stream" } }));
    const stream = adapter.prepare(current).stream(new AbortController().signal);
    const run = async () => {
      for await (const event of stream) {
        if (event.type === "part.delta" && event.delta === "Partial text") disconnect();
      }
    };
    await expect(run()).rejects.toMatchObject({ origin: "model", retryable: true, details: {
      httpStatus: 200, causes: [expect.objectContaining({ code: "ECONNRESET" })],
    } });
  });

  // SDK streams must deliver the caller's limit to the provider without expanding the configured output limit.
  it.each([{ requested: 400, expected: 400 }, { requested: 2000, expected: 1000 }])(
    "uses the smaller of the single-completion limit $requested and model configuration", async ({ requested, expected }) => {
      const model = new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({
        initialDelayInMs: null, chunkDelayInMs: null, chunks: [
          { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: 1, text: 1, reasoning: undefined },
          } },
        ],
      }) }) });
      const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), () => model);
      for await (const _event of adapter.prepare({ ...input, maxOutputTokens: requested }).stream(new AbortController().signal)) { /* Consume terminal state. */ }
      expect(model.doStreamCalls[0]!.maxOutputTokens).toBe(expected);
      expect(() => adapter.prepare({ ...input, maxOutputTokens: 0 })).toThrow("positive safe integer");
    });
  it.each([
    { modelId: "o3", thinking: "low", reasoning: true },
    { modelId: "deepseek-flash", thinking: "off", reasoning: true },
    { modelId: "o3", thinking: "high", reasoning: false },
    { modelId: "deepseek-flash", thinking: null, reasoning: false },
  ] as const)("Responses $modelId reasoning=$reasoning level=$thinking: the toggle controls requests and all returned reasoning is received normally", async ({ modelId, thinking, reasoning }) => {
    const current = structuredClone(input);
    current.settings.provider.protocol = "openai-responses";
    current.settings.model.modelId = modelId;
    current.settings.model.generation.temperature = null;
    current.settings.thinking = thinking;
    current.settings.model.capabilities.reasoning = reasoning;
    if (!reasoning) current.settings.model.capabilities.thinkingLevels = [];
    const response = { id: "response-thinking", model: modelId, created_at: 0 };
    const frames = [
      { type: "response.created", response: { ...response, status: "in_progress" } },
      { type: "response.output_item.added", output_index: 0, item: { id: "reasoning-1", type: "reasoning", summary: [] } },
      { type: "response.reasoning_summary_part.added", item_id: "reasoning-1", output_index: 0, summary_index: 0,
        part: { type: "summary_text", text: "" } },
      { type: "response.reasoning_summary_text.delta", item_id: "reasoning-1", output_index: 0, summary_index: 0, delta: "Visible summary" },
      { type: "response.reasoning_summary_part.done", item_id: "reasoning-1", output_index: 0, summary_index: 0,
        part: { type: "summary_text", text: "Visible summary" } },
      { type: "response.output_item.done", output_index: 0, item: { id: "reasoning-1", type: "reasoning",
        summary: [{ type: "summary_text", text: "Visible summary" }], encrypted_content: "encrypted-continuation" } },
      { type: "response.completed", response: { ...response, status: "completed", usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 } } },
    ];
    let request: Record<string, unknown> | undefined;
    const transport: typeof fetch = async (_url, init) => {
      request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""),
        { headers: { "content-type": "text/event-stream" } });
    };
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }),
      (value, key) => createProviderModel(value.settings.provider, value.settings.model, key, transport));
    const events: ModelEvent[] = [];
    for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
    // off encodes only a level; false omits reasoning options. Both still accept reasoning actually returned by the server.
    if (reasoning) {
      expect(request?.reasoning).toMatchObject({ summary: "auto", effort: thinking === "off" ? "none" : thinking });
      expect(request).toMatchObject({ store: false, include: ["reasoning.encrypted_content"] });
    } else {
      expect(request).not.toHaveProperty("reasoning");
      expect(request).not.toHaveProperty("include");
    }
    expect(events.find(event => event.type === "part.delta")).toMatchObject({ partId: "thinking:reasoning-1", delta: "Visible summary", channel: "summary" });
    expect(events.find(event => event.type === "part.end")).toMatchObject({
      continuation: { itemId: "reasoning-1", reasoningEncryptedContent: "encrypted-continuation" },
    });
  });

  it("surfaces a Responses rejection of a historical attachment without dropping it or resending", async () => {
    const current = structuredClone(transportInput);
    current.settings.provider.protocol = "openai-responses";
    current.messages = [
      { kind: "input", parts: [{ kind: "file", filename: "old.mp3", mediaType: "audio/mpeg", data: Uint8Array.of(80) }] },
      { kind: "input", parts: [{ kind: "text", text: "Continue the conversation" },
        { kind: "file", filename: "report.pdf", mediaType: "application/pdf", data: Uint8Array.of(42) }] },
    ];
    const original = structuredClone(current);
    const rejection = { error: { message: "This endpoint does not support MP3 files", param: "input[0].content[0].file_data" } };
    const transport = vi.fn<typeof fetch>(async () => Response.json(rejection, { status: 400 }));
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, transport);
    await expect(consume(adapter.prepare(current).stream(new AbortController().signal)))
      .rejects.toMatchObject({ origin: "model", code: "provider_error", message: rejection.error.message,
        retryable: true, details: { httpStatus: 400, responseBody: JSON.stringify(rejection) } });
    expect(transport).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(transport.mock.calls[0]![1]!.body));
    expect(body.input.map((message: { content: unknown }) => message.content)).toEqual([
      [{ type: "input_file", filename: "old.mp3", file_data: "data:audio/mpeg;base64,UA==" }],
      [{ type: "input_text", text: "Continue the conversation" },
        { type: "input_file", filename: "report.pdf", file_data: "data:application/pdf;base64,Kg==" }],
    ]);
    expect(current).toEqual(original);
  });

  it("reports an unencodable Responses video locally without sending a partial conversation", async () => {
    const current = structuredClone(transportInput);
    current.settings.provider.protocol = "openai-responses";
    current.messages.unshift({ kind: "input", parts: [
      { kind: "file", filename: "old.mp4", mediaType: "video/mp4", data: Uint8Array.of(80) },
    ] });
    const original = structuredClone(current);
    const transport = vi.fn<typeof fetch>();
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, transport);
    await expect(consume(adapter.prepare(current).stream(new AbortController().signal)))
      .rejects.toMatchObject({ origin: "software", code: "processing_error", retryable: false,
        details: { name: "AI_UnsupportedFunctionalityError" } });
    expect(transport).not.toHaveBeenCalled();
    expect(current).toEqual(original);
  });

  // Request projection contract: toggles do not alter history; off does not delete reasoning; filtering must not send empty assistants or lose tool calls.
  it("only the current request reasoning toggle controls historical reasoning and reenabling sends it back completely", () => {
    const current = structuredClone(input);
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "unused" }));
    current.settings.thinking = "off";
    current.messages = [
      { kind: "output", adapter: adapter.format(current.settings), scope: modelScope(current.settings),
        parts: [{ kind: "thinking", summary: "", text: "Only thought", continuation: { signature: "only-signature" } }] },
      { kind: "output", adapter: adapter.format(current.settings), scope: modelScope(current.settings), parts: [
        { kind: "thinking", summary: "", text: "Saved thought", continuation: { signature: "saved-signature" } },
        { kind: "text", text: "Saved answer", continuation: null },
        { kind: "toolcall", callId: "call", name: "read", input: { kind: "structured", value: {} }, continuation: null },
      ] },
      { kind: "result", callId: "call", name: "read", error: false, parts: [{ kind: "text", text: "Tool answer" }] },
    ];
    const original = structuredClone(current.messages);
    const enabled = sdkMessages(current);
    expect(JSON.stringify(enabled)).toContain("saved-signature");
    current.settings.model.capabilities.reasoning = false;
    const disabled = sdkMessages(current);
    expect(disabled.map(message => message.role)).toEqual(["assistant", "tool"]);
    expect(disabled[0]).toMatchObject({ content: [{ type: "text", text: "Saved answer" }, { type: "tool-call", toolCallId: "call" }] });
    expect(JSON.stringify(disabled)).not.toMatch(/thought|signature/);
    expect(current.messages).toEqual(original);
    current.settings.model.capabilities.reasoning = true;
    expect(sdkMessages(current)).toEqual(enabled);
  });

  // Plaintext reasoning is a protocol baseline; unknown domains and empty compatibility lists still preserve and resend it unchanged.
  it("decodes native Responses reasoning normally and continues with plaintext without compatibility packages", async () => {
    const current = structuredClone(input);
    current.settings.provider.protocol = "openai-responses";
    current.settings.provider.baseUrl = "https://example.invalid/v1";
    current.settings.model.modelId = "deepseek-flash";
    current.settings.thinking = "medium";
    current.settings.model.generation.temperature = null;
    const response = { id: "response-plain", model: "deepseek-flash", created_at: 0 };
    // DeepSeek's official Responses example uses reasoning_text; an empty summary produces no summary events.
    const frames = [
      { type: "response.created", response: { ...response, status: "in_progress" } },
      { type: "response.output_item.added", output_index: 0, item: { id: "rs_1", type: "reasoning", summary: [] } },
      { type: "response.content_part.added", item_id: "rs_1", output_index: 0, content_index: 0, part: { type: "reasoning_text", text: "" } },
      { type: "response.reasoning_text.delta", item_id: "rs_1", output_index: 0, content_index: 0, delta: "Assess " },
      { type: "response.reasoning_text.delta", item_id: "rs_1", output_index: 0, content_index: 0, delta: "the plan." },
      { type: "response.reasoning_text.done", item_id: "rs_1", output_index: 0, content_index: 0, text: "Assess the plan." },
      { type: "response.output_item.done", output_index: 0, item: { id: "rs_1", type: "reasoning", summary: [],
        content: [{ type: "reasoning_text", text: "Assess the plan." }] } },
      { type: "response.completed", response: { ...response, status: "completed", usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 } } },
    ];
    const requests: Record<string, unknown>[] = [];
    const transport: typeof fetch = async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""),
        { headers: { "content-type": "text/event-stream" } });
    };
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }),
      (value, key) => createProviderModel(value.settings.provider, value.settings.model, key, transport));
    const events: ModelEvent[] = [];
    for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
    expect(events.filter(event => event.type === "part.delta").map(event => event.delta)).toEqual(["Assess ", "the plan."]);
    const thought = events.find(event => event.type === "part.end");
    if (thought?.type !== "part.end") throw new Error("Missing thinking completion.");
    const next: ModelInput = { ...current, messages: [...current.messages, {
      kind: "output", adapter: adapter.format(current.settings), scope: modelScope(current.settings),
      parts: [{ kind: "thinking", summary: "", text: "Assess the plan.", continuation: thought.continuation ?? null }, { kind: "text", text: "Answer", continuation: null }],
    }] };
    for await (const _event of adapter.prepare(next).stream(new AbortController().signal)) { /* Check the actual serialized request. */ }
    expect(requests[0]?.reasoning).toMatchObject({ effort: "medium" });
    expect(requests[0]?.instructions).toBe(projectSystemPrompt(current.system));
    expect((requests[0]?.input as Array<{ role?: string }>)[0]?.role).toBe("user");
    const replay = requests[1]?.input as Array<{ type?: string; role?: string; content?: unknown }>;
    const assistant = replay.filter(item => item.role === "assistant");
    expect(JSON.stringify(assistant)).not.toContain("Assess the plan.");
    expect(JSON.stringify(assistant)).toContain("Answer");
    const reasoning = replay.find(item => item.type === "reasoning");
    expect(reasoning).toEqual({ type: "reasoning", content: [{ type: "reasoning_text", text: "Assess the plan." }] });
  });

  // Responses summary segments and full text can coexist; SDK summary events must neither duplicate delivery nor end the entire item early.
  it("real Responses decoding preserves full text, multiple summary paragraphs, and ciphertext in one reasoning block", async () => {
    const response = { id: "response", model: "test", created_at: 0 };
    const frames = [
      { type: "response.created", response: { ...response, status: "in_progress" } },
      { type: "response.output_item.added", output_index: 0, item: { type: "reasoning", id: "rs", summary: [] } },
      { type: "response.reasoning_text.delta", item_id: "rs", output_index: 0, content_index: 0, delta: "Full thought" },
      ...[0, 1].flatMap(summary_index => [
        { type: "response.reasoning_summary_part.added", item_id: "rs", output_index: 0, summary_index, part: { type: "summary_text", text: "" } },
        { type: "response.reasoning_summary_text.delta", item_id: `rs-alias-${summary_index}`, output_index: 0, summary_index, delta: `Summary ${summary_index}` },
        { type: "response.reasoning_summary_text.done", item_id: "rs", output_index: 0, summary_index, text: `Summary ${summary_index}` },
        { type: "response.reasoning_summary_part.done", item_id: "rs", output_index: 0, summary_index, part: { type: "summary_text", text: `Summary ${summary_index}` } },
      ]),
      { type: "response.output_item.done", output_index: 0, item: { type: "reasoning", id: "rs-final-alias",
        summary: [{ type: "summary_text", text: "Summary 0" }, { type: "summary_text", text: "Summary 1" }], encrypted_content: "opaque" } },
      { type: "response.completed", response: { ...response, status: "completed", usage: { input_tokens: 1, output_tokens: 3, total_tokens: 4 } } },
    ];
    const transport: typeof fetch = async () => new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream" } });
    const current = structuredClone(input);
    current.settings.provider.protocol = "openai-responses";
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }),
      (value, key) => createProviderModel(value.settings.provider, value.settings.model, key, transport));
    const events: ModelEvent[] = [];
    for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
    expect(events.filter(event => event.type === "part.start")).toHaveLength(1);
    expect(events.filter(event => event.type === "part.end")).toHaveLength(1);
    expect(events.filter(event => event.type === "part.delta")).toEqual([
      { type: "part.delta", partId: "thinking:rs", delta: "Full thought" },
      { type: "part.delta", partId: "thinking:rs", delta: "Summary 0", channel: "summary" },
      { type: "part.delta", partId: "thinking:rs", delta: "\n\n", channel: "summary" },
      { type: "part.delta", partId: "thinking:rs", delta: "Summary 1", channel: "summary" },
    ]);
    expect(events.find(event => event.type === "part.end")).toMatchObject({ continuation: { itemId: "rs", reasoningEncryptedContent: "opaque" } });
  });

  // An incomplete block does not invalidate terminal state: the execution state machine retains server metering before rejecting unclosed blocks.
  it("Responses reasoning without done still delivers received incomplete terminal state and usage", async () => {
    const response = { id: "response", model: "test", created_at: 0 };
    const frames = [
      { type: "response.created", response: { ...response, status: "in_progress" } },
      { type: "response.output_item.added", output_index: 0, item: { type: "reasoning", id: "rs", summary: [] } },
      { type: "response.reasoning_text.delta", item_id: "rs", output_index: 0, content_index: 0, delta: "Partial" },
      { type: "response.incomplete", response: { ...response, status: "incomplete", incomplete_details: { reason: "max_output_tokens" },
        usage: { input_tokens: 2, output_tokens: 3, total_tokens: 5 } } },
    ];
    const transport: typeof fetch = async () => new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream" } });
    const current = structuredClone(input);
    current.settings.provider.protocol = "openai-responses";
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }),
      (value, key) => createProviderModel(value.settings.provider, value.settings.model, key, transport));
    const events: ModelEvent[] = [];
    for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
    expect(events.filter(event => event.type === "part.end")).toEqual([]);
    expect(events.at(-1)).toMatchObject({ type: "finish", reason: "length", usage: { input: 2, output: 3, total: 5 } });
  });

  it("real Anthropic decoding preserves start redactedData and delta signatures", async () => {
    const frames = [
      { type: "message_start", message: { id: "response-thinking", type: "message", role: "assistant", model: "test", content: [],
        stop_reason: null, stop_sequence: null, usage: { input_tokens: 3, output_tokens: 0 } } },
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Reasoning" } },
      { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "signed-thinking" } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "redacted_thinking", data: "redacted-thinking" } },
      { type: "content_block_stop", index: 1 },
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } },
      { type: "message_stop" },
    ];
    const transport: typeof fetch = async () => new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream" } });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }),
      (value, key) => createProviderModel(value.settings.provider, value.settings.model, key, transport));
    const events: ModelEvent[] = [];
    const current = structuredClone(input);
    current.settings.model.generation.maxOutputTokens = 4096;
    for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
    expect(events.find(event => event.type === "part.delta")).toMatchObject({ partId: "thinking:0", delta: "Reasoning" });
    expect(events.filter(event => event.type === "part.end")).toEqual([
      expect.objectContaining({ continuation: { signature: "signed-thinking" } }),
      expect.objectContaining({ continuation: { redactedData: "redacted-thinking" } }),
    ]);
  });

  it.each(["openai-chat", "openai-responses", "anthropic"] as const)("real %s providers encode text and images and decode streams without auth headers or redirects", async protocol => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1kAAAAASUVORK5CYII=", "base64");
    const response = { id: "response-1", model: "test", created_at: 0 };
    const frames = protocol === "openai-chat" ? [
      { id: "response-1", created: 0, model: "test", choices: [{ index: 0, delta: { role: "assistant", content: "Hello" }, finish_reason: null }] },
      { id: "response-1", created: 0, model: "test", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 } },
    ] : protocol === "anthropic" ? [
      { type: "message_start", message: { id: "response-1", type: "message", role: "assistant", model: "test", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 3, output_tokens: 0 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
      { type: "message_stop" },
    ] : [
      { type: "response.created", response: { ...response, status: "in_progress" } },
      { type: "response.output_item.added", output_index: 0, item: { id: "message-1", type: "message", role: "assistant", status: "in_progress", content: [] } },
      { type: "response.content_part.added", item_id: "message-1", output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } },
      { type: "response.output_text.delta", item_id: "message-1", output_index: 0, content_index: 0, delta: "Hello", logprobs: [] },
      { type: "response.output_item.done", output_index: 0, item: { id: "message-1", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Hello", annotations: [] }] } },
      { type: "response.completed", response: { ...response, status: "completed", usage: { input_tokens: 3, output_tokens: 1, total_tokens: 4 } } },
    ];
    let sent = 0;
    const transport: typeof fetch = async (_url, init) => {
      sent++;
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      expect(new Headers(init?.headers).has("x-api-key")).toBe(false);
      expect(init?.redirect).toBe("error");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).not.toHaveProperty("reasoning_effort");
      expect(body).not.toHaveProperty("reasoning");
      expect(body).not.toHaveProperty("thinking");
      const messages = (protocol === "openai-responses" ? body.input : body.messages) as { role: string; content: unknown }[];
      const content = messages.find(message => message.role === "user")!.content;
      if (protocol === "anthropic") expect(content).toMatchObject([
        { type: "text", text: "Read" },
        { type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } }
      ]);
      else if (protocol === "openai-responses") expect(content).toMatchObject([
        { type: "input_text", text: "Read" },
        { type: "input_image", image_url: `data:image/png;base64,${png.toString("base64")}` },
      ]);
      else expect(content).toMatchObject([
        { type: "text", text: "Read" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${png.toString("base64")}` } }
      ]);
      return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join("") + (protocol === "openai-chat" ? "data: [DONE]\n\n" : ""), { headers: { "content-type": "text/event-stream" } });
    };
    const current = structuredClone(input);
    current.settings.provider.protocol = protocol; current.settings.provider.auth = "none"; current.settings.thinking = "off";
    current.settings.model.capabilities.reasoning = false;
    current.messages = [{ kind: "input", parts: [
      { kind: "text", text: "Read" },
      { kind: "file", mediaType: "image/png", data: png },
    ] }];
    const adapter = new AiSdkAdapter(async () => { throw new Error("Anonymous execution must not read credentials"); },
      (value, key) => createProviderModel(value.settings.provider, value.settings.model, key, transport));
    const events: ModelEvent[] = [];
    for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
    expect(sent).toBe(1);
    expect(events.find(e => e.type === "part.delta")).toMatchObject({ delta: "Hello" });
    expect(events.at(-1)).toMatchObject({ type: "finish", reason: "stop", usage: { input: 3, output: 1, total: 4 } });
  });

  it("rejects remote plaintext authentication during preparation without reading credentials", () => {
    const current = structuredClone(input); current.settings.provider.baseUrl = "http://example.invalid/v1";
    const adapter = new AiSdkAdapter(async () => { throw new Error("Must not read credentials"); });
    expect(() => adapter.prepare(current)).toThrow();
  });

  it("complete unknown-tool calls reach execution without SDK execution or conversion into stream failures", async () => {
    const model = new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ initialDelayInMs: null, chunkDelayInMs: null, chunks: [
      { type: "stream-start", warnings: [] },
      { type: "tool-call", toolCallId: "unknown-1", toolName: "unavailable", input: '{"resource_id":"note"}' },
      { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage: {
        inputTokens: { total: 3, noCache: 3, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } } },
    ] }) }) });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), () => model);
    const events: ModelEvent[] = [];
    for await (const event of adapter.prepare(input).stream(new AbortController().signal)) events.push(event);
    expect(events.find(e => e.type === "part.end")).toMatchObject({ input: { kind: "structured", value: { resource_id: "note" } } });
    expect(events.at(-1)).toMatchObject({ type: "finish", reason: "tool-calls" });
    expect(JSON.stringify(events)).not.toContain("NoSuchToolError");
  });

  it("one stream retains reasoning signatures and tool arguments, finalizes metering per response, and projects subsequent assistant/tool messages", async () => {
    const model = new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ initialDelayInMs: null, chunkDelayInMs: null, chunks: [
      { type: "stream-start", warnings: [] },
      { type: "response-metadata", id: "response-1", modelId: "test", timestamp: new Date(0) },
      { type: "reasoning-start", id: "r" },
      { type: "reasoning-delta", id: "r", delta: "Think", providerMetadata: { anthropic: { signature: "signature-value", ignored: "secret-metadata" } } },
      { type: "reasoning-end", id: "r", providerMetadata: { anthropic: { signature: "signature-value" } } },
      { type: "tool-input-start", id: "call-1", toolName: "read" },
      { type: "tool-input-delta", id: "call-1", delta: '{"resource_id":"note"}' },
      { type: "tool-input-end", id: "call-1" },
      { type: "tool-call", toolCallId: "call-1", toolName: "read", input: '{"resource_id":"note"}' },
      { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage: {
        inputTokens: { total: 10, noCache: 8, cacheRead: 2, cacheWrite: undefined }, outputTokens: { total: 5, text: 3, reasoning: 2 } } },
    ] }) }) });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "credential-not-for-history" }), () => model);
    const prepared = adapter.prepare(input);
    const events: ModelEvent[] = [];
    for await (const event of prepared.stream(new AbortController().signal)) events.push(event);
    expect(model.doStreamCalls).toHaveLength(1);
    expect(model.doStreamCalls[0]).toMatchObject({ reasoning: "low", temperature: 0.2, maxOutputTokens: 1000 });
    expect(model.doStreamCalls[0]?.prompt[0]).toEqual({ role: "system", content: projectSystemPrompt(input.system) });
    expect(events.find(e => e.type === "part.end" && e.partId === "tool:call-1")).toMatchObject({ input: { kind: "structured", value: { resource_id: "note" } } });
    const end = events.at(-1)!;
    expect(end).toMatchObject({ type: "finish", reason: "tool-calls", responseId: "response-1", rawFinishReason: "tool_use", usage: { input: 10, output: 5, total: 15, reasoning: 2, cacheRead: 2 } });
    if (end.type !== "finish") throw new Error();
    const serialized = JSON.stringify(events);
    expect(serialized).toContain("signature-value"); expect(serialized).not.toContain("credential-not-for-history"); expect(serialized).not.toContain("secret-metadata");
    const thinking = events.find(e => e.type === "part.end" && e.partId === "thinking:r");
    if (thinking?.type !== "part.end") throw new Error("Missing thinking completion.");
    const next = sdkMessages({ ...input, messages: [...input.messages, { kind: "output", parts: [{ kind: "thinking", summary: "", text: "Think", continuation: thinking.continuation ?? null }, { kind: "toolcall", callId: "call-1", name: "read", input: { kind: "structured", value: { resource_id: "note" } }, continuation: null }], scope: modelScope(input.settings), adapter: adapter.format(input.settings) },
      { kind: "result", callId: "call-1", name: "read", error: false, parts: [{ kind: "text", text: "Note text" }] }] });
    expect(next.map(m => m.role)).toEqual(["user", "assistant", "tool"]);
    expect(JSON.stringify(next)).toContain("signature-value");
  });

  it("failed tools send only text projections without serializing text twice", () => {
    const text = 'cancelled: Stopped.\n{"partial":"Captured output"}';
    const messages = sdkMessages({ ...input, messages: [{ kind: "result", callId: "cancelled", name: "resource_call", error: true, parts: [{ kind: "text", text }] }] });
    expect(messages).toEqual([{ role: "tool", content: [{ type: "tool-result", toolCallId: "cancelled", toolName: "resource_call",
      output: { type: "error-text", value: text } }] }]);
  });

  it.each(["anthropic", "openai-responses", "openai-chat"] as const)("%s tool result files are delivered faithfully; Chat moves them to user messages only with an explicit compatibility package", protocol => {
    const png = new Uint8Array([1, 2, 3]);
    const current = structuredClone(input); current.settings.provider.protocol = protocol;
    current.settings.model.compatibility = [{ id: "toolFilesAsUserMessage" }];
    const messages = sdkMessages({ ...current, messages: [{ kind: "result", callId: "see", name: "resource_call", error: false,
      parts: [{ kind: "text", text: "a.png (image/png, 3 bytes)" }, { kind: "file", data: png, mediaType: "image/png", filename: "a.png" }] }] });
    if (protocol !== "openai-chat") {
      expect(messages).toEqual([{ role: "tool", content: [{ type: "tool-result", toolCallId: "see", toolName: "resource_call", output: { type: "content", value: [
        { type: "text", text: "a.png (image/png, 3 bytes)" }, { type: "file", data: { type: "data", data: png }, mediaType: "image/png", filename: "a.png" }] } }] }]);
      return;
    }
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ role: "tool", content: [{ output: { type: "text", value: expect.stringContaining("attached in the following user message: a.png") } }] });
    expect(messages[1]).toMatchObject({ role: "user", content: [{ type: "text" }, { type: "file", data: png, mediaType: "image/png", filename: "a.png" }] });
  });

  // Network errors have no HTTP response; the original cause distinguishes DNS, connect timeout, and other transport failures.
  it.each([
    { code: "ENOTFOUND", message: "getaddrinfo ENOTFOUND example.invalid" },
    { code: "UND_ERR_CONNECT_TIMEOUT", message: "Connect Timeout Error (attempted address: example.invalid:443, timeout: 10000ms)" },
  ])("transport failures ($code) preserve original cause and are retryable without SDK-internal retries", async ({ code, message }) => {
    const cause = Object.assign(new Error(message), { code });
    const transport = vi.fn<typeof fetch>(async () => { throw new TypeError("fetch failed", { cause }); });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "credential" }), undefined, transport);
    let failure: unknown;
    try { for await (const _event of adapter.prepare(transportInput).stream(new AbortController().signal)) { /* Consume the stream. */ } }
    catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(ModelFailure);
    expect(failure).toMatchObject({ message: "fetch failed", retryable: true, origin: "model", details: {
      message: "fetch failed", causes: [{ message, code }],
    } });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("SDK-local encoding exceptions are not classified as retryable upstream errors", async () => {
    const model = new MockLanguageModelV4({ doStream: async () => { throw new Error("Unsupported local input"); } });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "credential" }), () => model);
    await expect(consume(adapter.prepare(input).stream(new AbortController().signal)))
      .rejects.toMatchObject({ origin: "software", retryable: false, message: "Unsupported local input" });
  });

  it("model or adapter version changes do not block public text, and native data never crosses origins", () => {
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "credential" }));
    const current: ModelInput = { ...input, messages: [{
      kind: "output", adapter: "older-adapter", scope: "different-provider",
      parts: [
        { kind: "thinking", summary: "", text: "Foreign thought", continuation: { signature: "foreign-signature" } },
        { kind: "text", text: "Portable answer", continuation: { itemId: "foreign-message" } },
      ],
    }] };
    expect(() => adapter.prepare(current)).not.toThrow();
    expect(sdkMessages(current)).toEqual([{ role: "assistant", content: [
      { type: "reasoning", text: "Foreign thought", providerOptions: {} },
      { type: "text", text: "Portable answer", providerOptions: {} },
    ] }]);
  });
});

describe("Explicit native compaction", () => {
  const response = { id: "response-1", model: "test", created_at: 0 };
  const item = { type: "compaction", id: "cmp_1", encrypted_content: "ciphertext" };
  const responses = [
    { type: "response.created", response: { ...response, status: "in_progress" } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, encrypted_content: null } },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { ...response, status: "completed", usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 } } },
  ];
  const messages = [
    { type: "message_start", message: { id: "m1", type: "message", role: "assistant", model: "test", content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 3, output_tokens: 0 } } },
    { type: "content_block_start", index: 0, content_block: { type: "compaction", signature: "signed", content: "Prefix " } },
    { type: "content_block_delta", index: 0, delta: { type: "compaction_delta", content: "text " } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "compaction", stop_sequence: null }, usage: { output_tokens: 2 } },
    { type: "message_stop" },
  ];
  const request = (protocol: "openai-responses" | "anthropic"): ModelInput => {
    const current = structuredClone(transportInput);
    current.settings.provider.protocol = protocol;
    current.compact = true;
    current.messages.push({ kind: "output", adapter: "foreign", scope: "other", parts: [
      { kind: "thinking", text: "Thought", summary: "", continuation: null },
      { kind: "text", text: "Answer", continuation: null },
    ] });
    return current;
  };
  async function send(current: ModelInput, frames: unknown[]) {
    const transport = vi.fn<typeof fetch>(async () => new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream" } }));
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "credential" }), undefined, transport);
    const events: ModelEvent[] = [];
    for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
    const init = transport.mock.calls[0][1];
    return { events, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
  }

  it("round trips an encrypted Responses item before retained reasoning and appends the next trigger last", async () => {
    const current = request("openai-responses");
    const { events, body } = await send(current, responses);
    expect(body.input.at(-1)).toEqual({ type: "compaction_trigger" });
    expect(events).toMatchObject([
      { type: "compaction", checkpoint: { protocol: "openai-responses" } },
      { type: "finish", usage: { total: 5 }, timing: { outcome: "completed" } },
    ]);
    if (events[0].type !== "compaction") throw new Error("Expected checkpoint");
    current.checkpoint = events[0].checkpoint;
    current.settings.provider.id = "other";
    current.settings.model.modelId = "other-model";
    current.settings.provider.compatibility = [{ id: "responsesOmitStoredItems" }];
    const replay = await send(current, responses);
    expect(replay.body.input).toMatchObject([item, { role: "user" }, { type: "reasoning" }, { role: "assistant" }, { type: "compaction_trigger" }]);
  });

  it("replays signed Messages content verbatim and retains the beta on ordinary calls", async () => {
    const current = request("anthropic");
    const { events, headers, body } = await send(current, messages);
    expect(body.compaction).toEqual({ type: "summarize" });
    expect(headers.get("anthropic-beta")).toContain("compact-2026-09-04");
    expect(events).toMatchObject([
      { type: "compaction", checkpoint: { protocol: "anthropic", text: "Prefix text " } },
      { type: "finish", rawFinishReason: "compaction", usage: { total: 5 } },
    ]);
    if (events[0].type !== "compaction") throw new Error("Expected checkpoint");
    const replay = await send({ ...current, compact: false, checkpoint: events[0].checkpoint }, [
      messages[0], { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } }, messages[3],
      { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } }, messages[5],
    ]);
    expect(replay.body).not.toHaveProperty("compaction");
    expect(replay.headers.get("anthropic-beta")).toContain("compact-2026-09-04");
    expect(replay.body.messages[0]).toEqual({ role: "assistant", content: [{ type: "compaction", signature: "signed", content: "Prefix text " }] });
  });

  it("preserves a Messages output limit without diagnosing a rejected checkpoint or retrying", async () => {
    await expect(send(request("anthropic"), [messages[0],
      { type: "message_delta", delta: { stop_reason: "max_tokens", stop_sequence: null }, usage: { output_tokens: 1000 } },
      { type: "message_stop" }])).rejects.toMatchObject({ code: "incomplete", retryable: false });
  });

  it("extracts the completed Responses checkpoint without forwarding a sibling function call", async () => {
    const call = { type: "function_call", id: "fc_1", call_id: "call_1", name: "read" };
    const args = JSON.stringify({ resource_id: "files" });
    const { events } = await send(request("openai-responses"), [...responses.slice(0, 3),
      { type: "response.output_item.added", output_index: 1, item: { ...call, arguments: "" } },
      { type: "response.function_call_arguments.delta", item_id: call.id, output_index: 1, delta: args },
      { type: "response.function_call_arguments.done", item_id: call.id, output_index: 1, arguments: args },
      { type: "response.output_item.done", output_index: 1, item: { ...call, arguments: args, status: "completed" } },
      responses[3]]);
    expect(events).toMatchObject([
      { type: "compaction", checkpoint: { payload: { itemId: item.id, encryptedContent: item.encrypted_content } } },
      { type: "finish", reason: "tool-calls" },
    ]);
  });

  it("rejects unsigned blocks and duplicate encrypted items", async () => {
    await expect(send(request("anthropic"), messages.map(frame => frame.content_block
      ? { ...frame, content_block: { type: "compaction" } } : frame))).rejects.toMatchObject({ code: "native_compaction_failed", usage: { total: 5 } });
    await expect(send(request("openai-responses"), [...responses.slice(0, 3), responses[2], responses[3]]))
      .rejects.toMatchObject({ code: "native_compaction_failed" });
  });

  it("rejects a foreign checkpoint before the target protocol can encode it", () => {
    const adapter = new AiSdkAdapter(async () => null);
    // A payload the target can parse must still fail when its recorded protocol differs.
    expect(() => adapter.validate({ ...request("anthropic"), compact: false,
      checkpoint: { kind: "native", protocol: "openai-responses", payload: { signature: "signed" }, text: "Prefix" } }))
      .toThrow(expect.objectContaining({ code: "native_compaction_failed" }));
  });

  it.each([
    { errorCode: "compaction_signature_invalid", status: 400, code: "native_compaction_failed", retryable: false },
    { errorCode: "compaction_unavailable", status: 529, code: "provider_error", retryable: true },
    { errorCode: undefined, status: 400, code: "provider_error", retryable: true },
  ])("uses Messages checkpoint error codes independently of error text ($errorCode)", async ({ errorCode, status, code, retryable }) => {
    const body = JSON.stringify({ type: "error", error: { type: status === 529 ? "overloaded_error" : "invalid_request_error",
      message: "Compaction failed", details: { error_code: errorCode } } });
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "credential" }), undefined,
      async () => new Response(body, { status, headers: { "content-type": "application/json" } }));
    const current = request("anthropic");
    current.compact = false;
    current.checkpoint = { kind: "native", protocol: "anthropic", payload: { signature: "signed" }, text: "Prefix" };
    await expect(consume(adapter.prepare(current).stream(new AbortController().signal)))
      .rejects.toMatchObject({ code, retryable, details: { responseBody: body, httpStatus: status } });
  });
});

it("continues a Responses tool call on the same socket and exposes a disconnect before the caller retries over HTTP", async () => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  const sockets = new ResponsesSockets();
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing loopback port.");
    const current = structuredClone(input);
    current.conversationId = "conversation";
    current.settings.provider.protocol = "openai-responses";
    current.settings.provider.transport = "websocket-preferred";
    current.settings.provider.baseUrl = `http://127.0.0.1:${address.port}/v1`;
    const response = { id: "resp_1", model: "test", created_at: 1 };
    const call = { type: "function_call", id: "fc_1", call_id: "call_1", name: "read", arguments: '{"resource_id": "note"}' };
    const frames = [
      { type: "response.created", response: { ...response, status: "in_progress" } },
      { type: "response.output_item.added", output_index: 0, item: { ...call, arguments: "", status: "in_progress" } },
      { type: "response.function_call_arguments.delta", output_index: 0, item_id: call.id, delta: call.arguments },
      { type: "response.output_item.done", output_index: 0, item: { ...call, status: "completed" } },
      { type: "response.completed", response: { ...response, output: [call], status: "completed",
        usage: { input_tokens: 3, output_tokens: 1, total_tokens: 4 } } },
    ];
    const requests: unknown[] = [];
    let connections = 0;
    server.on("connection", socket => {
      connections++;
      socket.on("message", data => {
        requests.push(JSON.parse(data.toString()));
        if (requests.length === 2) socket.terminate();
        else for (const event of frames) socket.send(JSON.stringify(event));
      });
    });
    const http = vi.fn<typeof fetch>(async () => new Response(frames.map(event => `data: ${JSON.stringify(event)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream" } }));
    async function run() {
      const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, http, sockets);
      const events: ModelEvent[] = [];
      for await (const event of adapter.prepare(current).stream(new AbortController().signal)) events.push(event);
      return events.at(-1);
    }
    expect(await run()).toMatchObject({ type: "finish", responseId: response.id, reason: "tool-calls", timing: { transport: "websocket" } });
    current.messages = [...current.messages, { kind: "output", scope: modelScope(current.settings), adapter: "openai-responses/1",
      parts: [{ kind: "toolcall", callId: call.call_id, name: "read", input: { kind: "structured", value: { resource_id: "note" } }, continuation: { itemId: call.id } }] },
      { kind: "result", callId: call.call_id, name: "read", error: false, parts: [{ kind: "text", text: "Note text" }] }];
    await expect(run()).rejects.toMatchObject({ code: "websocket_transport", retryable: true, timing: { transport: "websocket-incremental" } });
    expect(connections).toBe(1);
    expect(requests[1]).toMatchObject({ type: "response.create", store: false, previous_response_id: response.id,
      input: [{ type: "function_call_output", call_id: call.call_id, output: "Note text" }] });
    expect(http).not.toHaveBeenCalled();
    expect(await run()).toMatchObject({ timing: { transport: "http-fallback" } });
    const body = JSON.parse(String(http.mock.calls[0]![1]?.body));
    expect(body.input).toHaveLength(3);
    expect(body).not.toHaveProperty("previous_response_id");
  } finally {
    sockets.close();
    for (const client of server.clients) client.terminate();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

it("preserves a throttled upgrade's retry delay and does not classify it as a broken WebSocket route", async () => {
  const server = createServer((_request, response) => {
    response.writeHead(429, { "Retry-After": "20", "Set-Cookie": "private" });
    response.end();
  });
  const sockets = new ResponsesSockets();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing loopback port.");
    const current = structuredClone(input);
    current.settings.provider.protocol = "openai-responses";
    current.settings.provider.transport = "websocket-preferred";
    current.settings.provider.baseUrl = `http://127.0.0.1:${address.port}/v1`;
    const http = vi.fn<typeof fetch>();
    const adapter = new AiSdkAdapter(async () => ({ kind: "api_key", key: "synthetic-key" }), undefined, http, sockets);
    const run = () => consume(adapter.prepare(current).stream(new AbortController().signal));
    const failure = await run().catch(error => error);
    expect(failure).toMatchObject({ code: "provider_error", details: { httpStatus: 429, responseHeaders: { "retry-after": "20" } } });
    expect(failure.details.responseHeaders).not.toHaveProperty("set-cookie");
    await expect(run()).rejects.toMatchObject({ code: "provider_error", timing: { transport: "websocket" } });
    expect(http).not.toHaveBeenCalled();
  } finally {
    sockets.close();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

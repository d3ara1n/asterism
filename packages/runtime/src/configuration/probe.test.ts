import { thinkingLevels } from "@asterism-app/sdk/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelProvider, ProviderModel } from "../shared/configuration.ts";
import { classifyProbeError, runConnectionProbe } from "./probe.ts";
import { applicationUserAgent } from "../shared/application.ts";

afterEach(() => vi.unstubAllEnvs());
const model: ProviderModel = { providerId: "provider", name: "Test", modelId: "test-model", enabled: true, contextWindow: null, cost: null, compatibility: [],
  capabilities: { reasoning: false, tools: true, thinkingLevels: [...thinkingLevels] }, generation: { temperature: null, topP: null, maxOutputTokens: null } };
const provider = (protocol: ModelProvider["protocol"]): ModelProvider => ({ id: "provider", name: "Test", protocol, baseUrl: "http://localhost:9999/v1", enabled: true, auth: "none", transport: "http", compaction: "summary", compatibility: [], apiKey: "" });
// Independent protocol response samples follow the success-response contracts of Responses, Chat Completions, and Messages respectively.
const responses = {
  "openai-responses": { id: "resp_1", object: "response", created_at: 1700000000, status: "completed", model: "test-model", error: null, incomplete_details: null,
    output: [{ id: "msg_1", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "OK", annotations: [] }] }],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } },
  "openai-chat": { id: "chat_1", object: "chat.completion", created: 1700000000, model: "test-model", choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } },
  anthropic: { id: "msg_1", type: "message", role: "assistant", model: "test-model", content: [{ type: "text", text: "OK" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
};
describe("Protocol connection tests", () => {
  // Probes without an owning conversation cannot share a global ID; they still carry the built-in client identity and honor UA overrides.
  it("affinity header connection tests use independent temporary IDs and allow compatibility settings to override the UA", async () => {
    const connection = { ...provider("openai-responses"), compatibility: [{ id: "affinityHeader", value: { header: "x-opencode-session" } }] };
    const transport = vi.fn<typeof fetch>(async () => Response.json(responses["openai-responses"]));
    const probe = () => runConnectionProbe({ provider: connection, model, credential: { kind: "none" as const }, signal: new AbortController().signal }, transport);
    await probe();
    await probe();
    const first = new Headers(transport.mock.calls[0]![1]?.headers);
    const second = new Headers(transport.mock.calls[1]![1]?.headers);
    const firstBody = JSON.parse(String(transport.mock.calls[0]![1]?.body));
    const secondBody = JSON.parse(String(transport.mock.calls[1]![1]?.body));
    expect(first.get("user-agent")).toBe(applicationUserAgent);
    expect(first.get("x-opencode-session")).toBeTruthy();
    expect(second.get("x-opencode-session")).toBeTruthy();
    expect(first.get("x-opencode-session")).not.toBe(second.get("x-opencode-session"));
    expect(typeof firstBody.prompt_cache_key).toBe("string");
    expect(typeof secondBody.prompt_cache_key).toBe("string");
    expect(firstBody.prompt_cache_key).not.toBe(secondBody.prompt_cache_key);
    await runConnectionProbe({ provider: connection, model: { ...model,
      compatibility: [{ id: "customUserAgent", value: { userAgent: "CustomProbe/1.0" } }, { id: "responsesOmitPromptCacheKey" }] },
      credential: { kind: "none" as const }, signal: new AbortController().signal }, transport);
    expect(new Headers(transport.mock.calls[2]![1]?.headers).get("user-agent")).toBe("CustomProbe/1.0");
    expect(JSON.parse(String(transport.mock.calls[2]![1]?.body))).not.toHaveProperty("prompt_cache_key");
  });
  it("never sends API keys to remote plaintext HTTP endpoints", async () => {
    const transport = vi.fn<typeof fetch>();
    await expect(runConnectionProbe({ provider: { ...provider("openai-chat"), auth: "api_key", baseUrl: "http://example.test/v1" },
      model, credential: { kind: "none" as const }, signal: new AbortController().signal }, transport)).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });
  it.each(["openai-responses", "openai-chat", "anthropic"] as const)("%s explicitly requests the correct endpoint and never uses environment keys without authentication", async protocol => {
    vi.stubEnv("OPENAI_API_KEY", "environment-key-must-not-be-used");
    vi.stubEnv("ANTHROPIC_API_KEY", "environment-key-must-not-be-used");
    const transport = vi.fn<typeof fetch>(async () => Response.json(responses[protocol]));
    // Probes verify connectivity only; send a minimal request without reasoning options even when the model menu has no levels.
    await runConnectionProbe({ provider: { ...provider(protocol), compatibility: [{ id: "systemMessageInMessages", value: { role: "developer" } }, { id: "responsesReasoning", value: {} }, { id: "messagesPromptCaching" }] }, model: { ...model,
      capabilities: { ...model.capabilities, reasoning: true, thinkingLevels: [] },
      compatibility: [{ id: "systemMessageInMessages", value: { role: "developer" } }, { id: "responsesReasoning", value: {} }, { id: "toolFilesAsUserMessage" }],
      generation: { temperature: 0.3, topP: 0.8, maxOutputTokens: 1000 } },
      credential: { kind: "none" as const }, signal: new AbortController().signal }, transport);
    expect(transport).toHaveBeenCalledTimes(1);
    const [url, init] = transport.mock.calls[0]!;
    const suffix = protocol === "openai-responses" ? "/responses" : protocol === "openai-chat" ? "/chat/completions" : "/messages";
    expect(String(url)).toBe("http://localhost:9999/v1" + suffix);
    const headers = new Headers(init?.headers);
    expect(headers.has("authorization")).toBe(false);
    expect(headers.has("x-api-key")).toBe(false);
    expect(JSON.stringify(init)).not.toContain("environment-key-must-not-be-used");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: "test-model", temperature: 0.3, top_p: 0.8 });
    expect(body.max_output_tokens ?? body.max_tokens ?? body.max_completion_tokens).toBe(1000);
    expect(body).not.toHaveProperty("reasoning");
    expect(body).not.toHaveProperty("reasoning_effort");
    expect(body).not.toHaveProperty("thinking");
    if (protocol === "anthropic") expect(body).not.toHaveProperty("cache_control");
    if (protocol === "openai-responses") {
      expect(body.store).toBe(false);
      expect(typeof body.prompt_cache_key).toBe("string");
      expect(body).not.toHaveProperty("include");
      expect(body).not.toHaveProperty("instructions");
    } else {
      expect(body).not.toHaveProperty("prompt_cache_key");
    }
    expect(init?.redirect).toBe("error");
  });
  it("tests an OAuth Responses model with a stateless stream to completion", async () => {
    const transport = vi.fn<typeof fetch>(async () => new Response(`data: ${JSON.stringify({ type: "response.completed", response: responses["openai-responses"] })}\n\n`,
      { headers: { "content-type": "text/event-stream" } }));
    await runConnectionProbe({ provider: { ...provider("openai-responses"), auth: "oauth", oauthProvider: "chatgpt" }, model,
      credential: { kind: "oauth", provider: "chatgpt", accessToken: "test-access-token" }, signal: new AbortController().signal }, transport);
    const [, init] = transport.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toMatchObject({ stream: true, store: false });
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-access-token");
  });
  it("does not retry authentication errors or return keys from server errors", async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ error: { message: "echoed-secret", type: "authentication_error", code: "invalid_api_key" } }, { status: 401 }));
    let failure: unknown;
    try { await runConnectionProbe({ provider: { ...provider("openai-chat"), auth: "api_key" }, model, credential: { kind: "api_key" as const, key: "test-key" }, signal: new AbortController().signal }, transport); }
    catch (error) { failure = error; }
    expect(transport).toHaveBeenCalledTimes(1);
    expect(new Headers(transport.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer test-key");
    expect(classifyProbeError(failure).error).toBe("authentication");
    expect(JSON.stringify(classifyProbeError(failure))).not.toMatch(/echoed-secret|test-key/);
  });
});

it("does not treat an HTTP 200 Responses failure envelope as a successful probe", async () => {
  const transport: typeof fetch = async () => Response.json({ status: "failed", error: { message: "failed" }, output: [] });
  await expect(runConnectionProbe({ provider: provider("openai-responses"), model,
    credential: { kind: "none" }, signal: new AbortController().signal }, transport))
    .rejects.toMatchObject({ code: "response_parsing" });
});

it.each([
  ["https://api.anthropic.com", "https://api.anthropic.com/v1/messages"],
  ["https://relay.invalid/provider/v1/", "https://relay.invalid/provider/v1/messages"],
  ["https://relay.invalid", "https://relay.invalid/messages"],
])("preserves the Messages API prefix and credential scheme for %s", async (baseUrl, expected) => {
  const transport = vi.fn<typeof fetch>(async () => Response.json(responses.anthropic));
  await runConnectionProbe({ provider: { ...provider("anthropic"), auth: "api_key", baseUrl }, model,
    credential: { kind: "api_key", key: "synthetic" }, signal: new AbortController().signal }, transport);
  const [url, init] = transport.mock.calls[0]!;
  expect(String(url)).toBe(expected);
  const headers = new Headers(init?.headers);
  expect(headers.get("x-api-key")).toBe("synthetic");
  expect(headers.has("authorization")).toBe(false);
  expect(headers.get("anthropic-version")).toBe("2023-06-01");
});

it.each(["response.completed", "response.output_text.delta"])("requires a completed Responses result with output in an OAuth probe (%s)", async type => {
  const transport: typeof fetch = async () => new Response(`data: ${JSON.stringify({ type, response: {}, delta: "OK" })}\n\n`);
  await expect(runConnectionProbe({ provider: { ...provider("openai-responses"), auth: "oauth", oauthProvider: "chatgpt" }, model,
    credential: { kind: "oauth", provider: "chatgpt", accessToken: "synthetic" }, signal: new AbortController().signal }, transport))
    .rejects.toMatchObject({ code: "response_parsing" });
});

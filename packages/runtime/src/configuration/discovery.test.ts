import { describe, expect, it, vi } from "vitest";
import type { ModelProvider } from "../shared/configuration.ts";
import { discoverModels } from "./discovery.ts";

const provider: ModelProvider = {
  id: "relay", name: "Relay", baseUrl: "https://example.test/proxy/v1/", protocol: "openai-responses",
  enabled: true, auth: "api_key", apiKey: "key", transport: "http", compaction: "summary", compatibility: [],
};

describe("Model discovery protocols and transport boundaries", () => {
  // Catalog format is independent of message protocol; standard data/id catalogs work with all three connections.
  it.each(["openai-chat", "openai-responses", "anthropic"] as const)("%s preserves paths, sends explicit credentials, and deduplicates without guessing capabilities from names", async protocol => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({
      data: [{ id: "vendor/reasoner" }, { id: "vendor/reasoner" }, { id: "other", capabilities: "nonstandard" }],
    }));
    const result = await discoverModels({ provider: { ...provider, protocol }, credential: { kind: "api_key" as const, key: "test-only" }, signal: new AbortController().signal }, transport);
    const [url, init] = transport.mock.calls[0]!;
    expect(String(url)).toBe("https://example.test/proxy/v1/models");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(protocol === "anthropic" ? null : "Bearer test-only");
    expect(headers.get("x-api-key")).toBe(protocol === "anthropic" ? "test-only" : null);
    expect(init).toMatchObject({ method: "GET", redirect: "error" });
    expect(result).toEqual([{ modelId: "vendor/reasoner", name: "vendor/reasoner" }, { modelId: "other", name: "other" }]);
  });

  it("lists visible OAuth models from the configured gateway", async () => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ models: [
      { slug: "available", display_name: "Available", visibility: "list" },
      { slug: "hidden", display_name: "Hidden", visibility: "hide" },
    ] }));
    const result = await discoverModels({ provider: { ...provider, auth: "oauth", oauthProvider: "chatgpt" },
      credential: { kind: "oauth", provider: "chatgpt", accessToken: "test-access-token" }, signal: new AbortController().signal }, transport);
    expect(result).toEqual([{ modelId: "available", name: "Available" }]);
    const [url, init] = transport.mock.calls[0]!;
    expect(String(url)).toBe("https://example.test/proxy/v1/models");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-access-token");
  });

  // Anthropic catalog metadata and pagination are independent of inference protocol; unauthenticated connections send no credentials.
  it.each(["openai-chat", "openai-responses", "anthropic"] as const)("%s recognizes Anthropic metadata and paginates by cursor", async protocol => {
    const calls: string[] = [];
    const transport = vi.fn<typeof fetch>(async (url, init) => {
      calls.push(String(url));
      if (new URL(url instanceof Request ? url.url : url).pathname.endsWith("/v1/v1/models"))
        return new Response("", { status: 404 });
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBeNull();
      expect(headers.get("x-api-key")).toBeNull();
      expect(headers.get("anthropic-version")).toBe(protocol === "anthropic" ? "2023-06-01" : null);
      return Response.json(calls.length === 1 ? {
        data: [{ id: "first", display_name: "First", max_input_tokens: 200000,
          capabilities: { thinking: { supported: true, types: { disabled: { supported: true } } },
            effort: { low: { supported: true }, high: { supported: true }, max: { supported: false } } } }],
        has_more: true, last_id: "first",
      } : { data: [{ id: "second" }], has_more: false });
    });
    const result = await discoverModels({ provider: { ...provider, protocol, auth: "none" }, credential: { kind: "none" as const }, signal: new AbortController().signal }, transport);
    expect(calls).toEqual([
      "https://example.test/proxy/v1/models", "https://example.test/proxy/v1/v1/models",
      "https://example.test/proxy/v1/models?after_id=first",
    ]);
    expect(result).toEqual([
      { modelId: "first", name: "First", contextWindow: 200000, reasoning: true, thinkingLevels: ["off", "low", "high"] },
      { modelId: "second", name: "second" },
    ]);
  });

  // Zhipu /api/v1/models uses models/slug in observed responses; the same catalog is accepted regardless of inference protocol or domain.
  it.each(["openai-chat", "openai-responses", "anthropic"] as const)("%s recognizes Codex-style catalogs and imports only supported metadata", async protocol => {
    const transport = vi.fn<typeof fetch>(async () => Response.json({ models: [
      { slug: "glm-5.3", display_name: "GLM 5.3", context_window: 1048576,
        supported_reasoning_levels: [{ effort: "low" }, { effort: "high" }, { effort: "max" }],
        base_instructions: "Client instructions", experimental_supported_tools: ["shell"] },
      { slug: "glm-5-turbo", supported_reasoning_levels: [] },
      { slug: "glm-5.3" },
    ] }));
    expect(await discoverModels({ provider: { ...provider, protocol }, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal }, transport)).toEqual([
      { modelId: "glm-5.3", name: "GLM 5.3" },
      { modelId: "glm-5-turbo", name: "glm-5-turbo" },
    ]);
    expect(transport).toHaveBeenCalledTimes(2);
  });

  // Anthropic authentication is not Bearer; server error bodies may contain credentials and must not reach the UI.
  it("Anthropic uses x-api-key and returns only fixed error categories", async () => {
    const transport = vi.fn<typeof fetch>(async (_url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("x-api-key")).toBe("private-test-key");
      expect(headers.get("authorization")).toBeNull();
      return new Response("private-test-key", { status: 401 });
    });
    await expect(discoverModels({ provider: { ...provider, protocol: "anthropic" }, credential: { kind: "api_key" as const, key: "private-test-key" }, signal: new AbortController().signal }, transport))
      .rejects.toMatchObject({ code: "authentication", message: "Model discovery failed: authentication." });
  });

  // A missing endpoint differs from a valid empty list; bad responses and repeated cursors cannot appear as successful partial catalogs.
  it("distinguishes empty lists, missing endpoints, and invalid pagination", async () => {
    const input = { provider, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal };
    expect(await discoverModels(input, async () => Response.json({ data: [] }))).toEqual([]);
    await expect(discoverModels(input, async () => new Response("", { status: 404 }))).rejects.toMatchObject({ code: "unsupported" });
    expect(await discoverModels(input, async () => Response.json({ models: [] }))).toEqual([]);
    const repeated = vi.fn<typeof fetch>(async () => Response.json({ data: [{ id: "same" }], has_more: true, last_id: "same" }));
    await expect(discoverModels(input, repeated)).rejects.toMatchObject({ code: "protocol" });
    expect(repeated).toHaveBeenCalledTimes(4);
  });

  // Guess only known structures: unknown, ambiguous, or corrupt responses cannot degrade to successful empty lists or partial catalogs.
  it.each([
    { label: "unknown structure", body: { items: [] } },
    { label: "ambiguous catalog", body: { data: [], models: [{ slug: "other" }] } },
    { label: "Codex entry missing slug", body: { models: [{ slug: "valid" }, { id: "wrong-field" }] } },
    { label: "corrupt recognized Anthropic metadata", body: { data: [{ id: "model", capabilities: { thinking: { supported: "yes" } } }] } },
  ])("rejects $label", async ({ body }) => {
    const transport = vi.fn<typeof fetch>(async () => Response.json(body));
    await expect(discoverModels({ provider, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal }, transport))
      .rejects.toMatchObject({ code: "protocol", message: "Model discovery failed: protocol." });
    expect(transport).toHaveBeenCalledTimes(2);
  });

  // Both suffixes are literal additions: paths containing v1 are neither removed nor interpreted.
  it.each([
    { baseUrl: "https://example.test", endpoints: ["https://example.test/models", "https://example.test/v1/models"] },
    { baseUrl: "https://example.test/proxy///", endpoints: ["https://example.test/proxy/models", "https://example.test/proxy/v1/models"] },
    { baseUrl: "https://example.test/proxy/v1/", endpoints: ["https://example.test/proxy/v1/models", "https://example.test/proxy/v1/v1/models"] },
  ])("appends both candidates without rewriting $baseUrl", async ({ baseUrl, endpoints }) => {
    const transport = vi.fn<typeof fetch>(async url => String(url) === endpoints[0]
      ? Response.json({ data: [{ id: "direct" }] }) : new Response("", { status: 404 }));
    expect(await discoverModels({ provider: { ...provider, baseUrl }, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal }, transport))
      .toEqual([{ modelId: "direct", name: "direct" }]);
    expect(transport.mock.calls.map(([url]) => String(url))).toEqual(endpoints);
  });

  // HTTP success is not catalog success; failed parsing or incomplete pagination must not win the race.
  it.each([
    { label: "missing endpoint", response: () => new Response("", { status: 404 }) },
    { label: "HTML with HTTP 200", response: () => new Response("<!doctype html><title>Gateway</title>", { headers: { "content-type": "text/html" } }) },
    { label: "invalid model entry", response: () => Response.json({ data: [{ id: "partial" }, {}] }) },
    { label: "invalid pagination", response: () => Response.json({ data: [{ id: "partial" }], has_more: true }) },
  ])("uses the other complete catalog after $label", async ({ response }) => {
    const transport = vi.fn<typeof fetch>(async url => String(url).endsWith("/v1/v1/models")
      ? Response.json({ data: [{ id: "valid" }] }) : response());
    expect(await discoverModels({ provider, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal }, transport))
      .toEqual([{ modelId: "valid", name: "valid" }]);
  });

  // Each candidate owns its cursor and model collection; a rejected later page cannot supply a partial result.
  it("keeps pagination and models separate between candidates", async () => {
    const transport = vi.fn<typeof fetch>(async url => {
      const endpoint = new URL(String(url));
      if (endpoint.searchParams.has("after_id")) return new Response("", { status: 500 });
      return endpoint.pathname.endsWith("/v1/v1/models")
        ? Response.json({ data: [{ id: "complete" }] })
        : Response.json({ data: [{ id: "partial" }], has_more: true, last_id: "partial" });
    });
    expect(await discoverModels({ provider, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal }, transport))
      .toEqual([{ modelId: "complete", name: "complete" }]);
  });

  // Preserve a useful existing category instead of exposing Promise.any's generic AggregateError.
  it("reports the direct endpoint failure when both candidates fail differently", async () => {
    const transport = vi.fn<typeof fetch>(async url => new Response("", {
      status: String(url).endsWith("/v1/v1/models") ? 404 : 401,
    }));
    await expect(discoverModels({ provider, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal }, transport))
      .rejects.toMatchObject({ code: "authentication" });
  });

  // Discovery and execution follow the same HTTPS rules; misconfiguration cannot send keys over remote plaintext connections.
  it("rejects credentialed remote HTTP before sending a request", async () => {
    const transport = vi.fn<typeof fetch>();
    await expect(discoverModels({ provider: { ...provider, baseUrl: "http://example.test/v1" }, credential: { kind: "api_key" as const, key: "test" }, signal: new AbortController().signal }, transport))
      .rejects.toMatchObject({ code: "configuration" });
    expect(transport).not.toHaveBeenCalled();
  });
});

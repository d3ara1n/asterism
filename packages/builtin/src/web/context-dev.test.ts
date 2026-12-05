import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonSchema, webFetchResultSchema, webSearchResultSchema } from "@asterism-app/sdk/contracts";
import { contextDevWebProvider } from "./context-dev.ts";

const url = "https://example.com/article";
const options = () => ({ signal: new AbortController().signal });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Context.dev Web adapter", () => {
  it("uses keyless search without inheriting env credentials, omits highlights, and reports unapplied filters", async () => {
    vi.stubEnv("CONTEXT_DEV_API_KEY", "env-key");
    vi.stubEnv("CONTEXT_DEV_BASE_URL", "https://env.example/v1");
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      request_id: "req-search-keyless",
      query: "runtime",
      cache_metadata: { status: "miss", age_ms: 0 },
      results: [{
        url,
        title: "Article",
        description: "Summary snippet",
        relevance: "high",
        highlights: { code: "NOT_REQUESTED", highlights: null },
        markdown: { code: "NOT_REQUESTED", markdown: null },
      }],
    }));
    vi.stubGlobal("fetch", transport);

    const provider = contextDevWebProvider.create({ settings: {} });
    const result = await provider.search!({
      query: "runtime",
      maxResults: 150,
      includeDomains: ["example.com"],
      excludeDomains: ["spam.example"],
      publishedAfter: "2026-08-01",
      publishedBefore: "2026-09-01",
      language: "zh-CN",
      region: "US",
    }, options());

    const [endpoint, init] = transport.mock.calls[0];
    expect(endpoint).toBe("https://api.context.dev/v1/web/search");
    const headers = new Headers(init?.headers);
    expect(headers.has("Authorization")).toBe(false);
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      query: "runtime",
      numResults: 100,
      includeDomains: ["example.com"],
      excludeDomains: ["spam.example"],
      country: "us",
      languages: ["zh"],
    });
    expect(body.highlightsOptions).toBeUndefined();
    expect(body.markdownOptions).toBeUndefined();
    expect(result).toMatchObject({
      requestId: "req-search-keyless",
      documents: [{ url, title: "Article", content: [{ kind: "snippet", format: "text", text: "Summary snippet" }] }],
    });
    expect(result.hints.map(({ code, parameter }) => [code, parameter])).toEqual([
      ["unsupported_parameter", "publishedAfter"],
      ["unsupported_parameter", "publishedBefore"],
      ["parameter_adjusted", "language"],
      ["keyless_limitation", undefined],
      ["parameter_adjusted", "maxResults"],
    ]);
    const encoded = webSearchResultSchema.encode({ ...result, provider: "context-dev", query: "runtime" });
    expect(jsonSchema.safeParse(encoded).success).toBe(true);
  });

  it("requests main-content highlights without full page Markdown when authenticated", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      request_id: "req-search-auth",
      query: "agent tools",
      partial: true,
      cache_metadata: { status: "hit", age_ms: 1200 },
      key_metadata: { credits_consumed: 2, credits_remaining: 998 },
      results: [{
        url,
        title: "Article",
        description: "Short snippet",
        relevance: "high",
        highlights: { code: "SUCCESS", highlights: ["[Overview] Key passage."] },
        markdown: { code: "SUCCESS", markdown: "# Full page should not be emitted by search" },
      }],
    }));
    vi.stubGlobal("fetch", transport);

    const provider = contextDevWebProvider.create({ settings: { apiKey: "saved-key", searchContent: "highlights" } });
    const result = await provider.search!({ query: "agent tools", maxResults: 5 }, options());

    const [, init] = transport.mock.calls[0];
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer saved-key");
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      query: "agent tools",
      numResults: 5,
      highlightsOptions: { enabled: true },
      markdownOptions: { useMainContentOnly: true, shortenBase64Images: true },
    });
    expect(body.markdownOptions.enabled).toBeUndefined();
    expect(result).toMatchObject({
      requestId: "req-search-auth",
      usage: [{ name: "credits", amount: 2, unit: "credits" }],
      hints: [{ code: "partial_results" }],
      documents: [{
        url,
        title: "Article",
        content: [
          { kind: "snippet", format: "text", text: "Short snippet" },
          { kind: "excerpt", format: "markdown", text: "[Overview] Key passage." },
        ],
      }],
    });
  });

  it("supports snippets-only mode and truncates domain lists above the API cap", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      request_id: "req-snippets",
      query: "docs",
      cache_metadata: { status: "miss", age_ms: 0 },
      results: [],
    }));
    vi.stubGlobal("fetch", transport);

    const domains = Array.from({ length: 105 }, (_, i) => `d${i}.example.com`);
    const provider = contextDevWebProvider.create({ settings: { apiKey: "saved-key", searchContent: "snippets" } });
    const result = await provider.search!({ query: "docs", maxResults: 10, includeDomains: domains, language: "xx-invalid" }, options());

    const [, init] = transport.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    expect(body.includeDomains).toHaveLength(100);
    expect(body.highlightsOptions).toBeUndefined();
    expect(body.languages).toBeUndefined();
    expect(result.hints.map(({ code, parameter }) => [code, parameter])).toEqual([
      ["unsupported_parameter", "language"],
      ["parameter_adjusted", "includeDomains"],
    ]);
  });

  it("scrapes main-content Markdown with focused highlights when authenticated and maps metadata", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      request_id: "req-scrape-auth",
      url: "https://example.com/final",
      cache_metadata: { status: "miss", age_ms: 0 },
      key_metadata: { credits_consumed: 2, credits_remaining: 996 },
      markdown: { requested: true, success: true, data: "# Clean Body" },
      highlights: { requested: true, success: true, data: ["[Install] Run npm install."] },
      metadata: {
        title: "Final Title",
        author: "Ada",
        publishedTime: "2026-10-01T00:00:00Z",
        modifiedTime: "2026-10-02T00:00:00Z",
        image: "https://example.com/cover.png",
        favicon: "not-a-valid-url",
      },
    }));
    vi.stubGlobal("fetch", transport);

    const provider = contextDevWebProvider.create({ settings: { apiKey: "saved-key" } });
    const result = await provider.fetch!({ url, query: "how to install" }, options());

    const [endpoint, init] = transport.mock.calls[0];
    expect(endpoint).toBe("https://api.context.dev/v1/web/scrape");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer saved-key");
    expect(JSON.parse(String(init?.body))).toEqual({
      url,
      formats: { markdown: true, highlights: true },
      highlightsParams: { query: "how to install" },
      sharedParams: { mainContentOnly: true },
      markdownParams: { inlineImages: "placeholder" },
    });
    expect(result).toMatchObject({
      requestId: "req-scrape-auth",
      usage: [{ name: "credits", amount: 2, unit: "credits" }],
      hints: [],
      documents: [{
        url: "https://example.com/final",
        title: "Final Title",
        author: "Ada",
        image: "https://example.com/cover.png",
        dates: [
          { kind: "published", value: "2026-10-01T00:00:00Z" },
          { kind: "modified", value: "2026-10-02T00:00:00Z" },
        ],
        content: [
          { kind: "body", format: "markdown", text: "# Clean Body" },
          { kind: "excerpt", format: "markdown", text: "[Install] Run npm install." },
        ],
      }],
    });
    expect(result.documents[0].favicon).toBeUndefined();
    const encoded = webFetchResultSchema.encode({ ...result, provider: "context-dev", requestedUrl: url });
    expect(jsonSchema.safeParse(encoded).success).toBe(true);
  });

  it("falls back to basic keyless scrape when unauthenticated and reports unavailable focused excerpts", async () => {
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        request_id: "req-scrape-keyless",
        url,
        markdown: { requested: true, success: true, data: "# Keyless Body" },
      }))
      .mockResolvedValueOnce(Response.json({
        request_id: "req-scrape-partial",
        url,
        isPartial: true,
        markdown: { requested: true, success: true, data: "# Body Only" },
        highlights: { requested: true, success: false, data: null, error_code: "TIMEOUT", message: "Highlights timed out" },
      }));
    vi.stubGlobal("fetch", transport);

    const keyless = contextDevWebProvider.create({ settings: {} });
    const keylessResult = await keyless.fetch!({ url, query: "focus" }, options());
    expect(new Headers(transport.mock.calls[0][1]?.headers).has("Authorization")).toBe(false);
    expect(JSON.parse(String(transport.mock.calls[0][1]?.body))).toEqual({ url, formats: { markdown: true } });
    expect(keylessResult.hints).toEqual([expect.objectContaining({ code: "unsupported_parameter", parameter: "query" })]);

    const authed = contextDevWebProvider.create({ settings: { apiKey: "saved-key" } });
    const partialResult = await authed.fetch!({ url, query: "focus" }, options());
    expect(partialResult.documents[0].content).toEqual([{ kind: "body", format: "markdown", text: "# Body Only" }]);
    expect(partialResult.hints.map(hint => hint.code)).toEqual(["content_unavailable", "partial_results"]);
  });

  it("maps scrape failures, invalid payloads, HTTP status classes without retries, and caller cancellation", async () => {
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({
        request_id: "req-fail",
        url,
        markdown: { requested: true, success: false, data: null, error_code: "WEBSITE_BLOCKED", message: "Blocked by site" },
      }))
      .mockResolvedValueOnce(Response.json({ unexpected: true }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "bad query" }), { status: 422, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "rate limited" }), { status: 429, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", transport);

    const provider = contextDevWebProvider.create({ settings: { apiKey: "saved-key" } });
    await expect(provider.fetch!({ url }, options())).rejects.toMatchObject({ code: "request_failed" });
    await expect(provider.search!({ query: "q", maxResults: 5 }, options())).rejects.toMatchObject({ code: "protocol" });
    await expect(provider.search!({ query: "q", maxResults: 5 }, options())).rejects.toMatchObject({ code: "invalid_request" });
    await expect(provider.search!({ query: "q", maxResults: 5 }, options())).rejects.toMatchObject({ code: "request_failed" });
    // maxRetries: 0 ensures HTTP 429 is not retried inside the SDK.
    expect(transport).toHaveBeenCalledTimes(4);

    const controller = new AbortController();
    controller.abort();
    await expect(provider.search!({ query: "q", maxResults: 5 }, { signal: controller.signal })).rejects.not.toMatchObject({ name: "WebError" });
  });
});

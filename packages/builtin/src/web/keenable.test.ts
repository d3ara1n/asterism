import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonSchema, webFetchResultSchema, webSearchResultSchema } from "@asterism-app/sdk/contracts";
import { keenableWebProvider } from "./keenable.ts";

const url = "https://example.com/article";
const options = () => ({ signal: new AbortController().signal });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Keenable Web adapter", () => {
  it("uses the public API without inheriting a credential and keeps unapplied filters visible", async () => {
    // The SDK would use environment credentials and endpoint overrides if its options were omitted.
    vi.stubEnv("KEENABLE_API_KEY", "env-key");
    vi.stubEnv("KEENABLE_API_URL", "https://env.example");
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [{
      url, title: "Article", snippet: "Relevant passage", published_at: "2026-09-01T10:00:00Z",
    }] }, { headers: { "X-Request-Id": "search-id" } }));
    vi.stubGlobal("fetch", transport);

    const provider = keenableWebProvider.create({ settings: {} });
    const result = await provider.search!({
      query: "runtime", maxResults: 75, includeDomains: ["example.com", "example.org"],
      excludeDomains: ["blog.example.com"], publishedAfter: "2026-08-01T09:00:00+02:00", language: "en", region: "US",
    }, options());

    const [endpoint, init] = transport.mock.calls[0];
    expect(endpoint).toBe("https://api.keenable.ai/v1/search/public");
    const headers = new Headers(init?.headers);
    expect(headers.has("X-API-Key")).toBe(false);
    expect(headers.get("X-Keenable-Title")).toBe("Asterism");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      query: "runtime (site:example.com OR site:example.org)", exclude_domains: ["blog.example.com"],
      published_after: "2026-08-01T09:00:00+02:00", max_results: 50,
    });
    expect(result).toMatchObject({ requestId: "search-id", documents: [{
      url, content: [{ kind: "snippet", text: "Relevant passage" }], dates: [{ kind: "published", value: "2026-09-01T10:00:00Z" }],
    }] });
    expect(result.hints.map(({ code, parameter }) => [code, parameter])).toEqual([
      ["unsupported_parameter", "language"], ["unsupported_parameter", "region"], ["parameter_adjusted", "maxResults"],
    ]);
    const encoded = webSearchResultSchema.encode({ ...result, provider: "keenable", query: "runtime" });
    expect(jsonSchema.safeParse(encoded).success).toBe(true);
  });

  it("encodes a fetched page when optional response metadata is absent", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      results: [{ url, title: "Article", content: "# Body" }],
    })));
    const provider = keenableWebProvider.create({ settings: {} });
    const result = await provider.fetch!({ url }, options());
    const encoded = webFetchResultSchema.encode({ ...result, provider: "keenable", requestedUrl: url });
    expect(jsonSchema.parse(encoded)).toMatchObject({
      documents: [{ url, content: [{ kind: "body", text: "# Body" }] }],
    });
  });

  it("uses the saved API key for retrieval and keeps the page body instead of requesting a generated answer", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [{
      url, title: "Article", content: "# Body...", truncated: true,
      usage: { sku: "fetch", amount: 1, credits: 1, cost: { amount: 0.004, currency: "usd" } },
    }] }));
    vi.stubGlobal("fetch", transport);

    const provider = keenableWebProvider.create({ settings: { apiKey: "saved-key" } });
    const result = await provider.fetch!({ url, maxCharacters: 9, query: "Introduction" }, options());
    const [endpoint, init] = transport.mock.calls[0];
    expect(endpoint).toBe("https://api.keenable.ai/v1/fetch");
    expect(new Headers(init?.headers).get("X-API-Key")).toBe("saved-key");
    expect(JSON.parse(String(init?.body))).toEqual({ urls: [url], content: { max_chars: 9 } });
    expect(result).toMatchObject({
      documents: [{ url, content: [{ kind: "body", format: "markdown", text: "# Body...", truncated: true }] }],
      hints: [{ code: "unsupported_parameter", parameter: "query" }],
    });
    expect(result.usage).toContainEqual({ name: "total", amount: 0.004, unit: "currency", currency: "USD" });
  });

  it("reports a page error inside a successful API response as a retrieval failure", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      results: [{ url, error: { status: 404, code: "page_not_found", message: "Page not found" } }],
    })));
    const provider = keenableWebProvider.create({ settings: {} });
    await expect(provider.fetch!({ url }, options())).rejects.toMatchObject({ code: "request_failed", sourceStatus: 404 });
  });

  it("does not let the SDK turn an invalid response into an empty search success", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ results: [] }))
      .mockResolvedValueOnce(Response.json({ status: "unexpected" })));
    const provider = keenableWebProvider.create({ settings: {} });
    const request = { query: "anything", maxResults: 4 };
    await expect(provider.search!(request, options())).resolves.toMatchObject({ documents: [] });
    await expect(provider.search!(request, options())).rejects.toMatchObject({ code: "protocol" });
  });

  it("forwards the configured search mode and preserves structured warning codes", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      results: [{ url, title: "Article", snippet: "Fast match" }],
      warnings: [{ code: "deprecated_parameter", path: "/safety_mode", message: "Use moderation instead." }],
    }));
    vi.stubGlobal("fetch", transport);
    const provider = keenableWebProvider.create({ settings: { apiKey: "saved-key", mode: "realtime" } });
    const result = await provider.search!({ query: "news", maxResults: 5 }, options());
    const [, init] = transport.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({ query: "news", mode: "realtime", max_results: 5 });
    expect(result.hints).toEqual([{ code: "deprecated_parameter", message: "Use moderation instead." }]);
  });
});

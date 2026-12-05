import { afterEach, describe, expect, it, vi } from "vitest";
import { APIUserAbortError } from "@perplexity-ai/perplexity_ai";
import { perplexityResponse, perplexitySearchOptions, perplexityWebProvider } from "./perplexity.ts";

const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());

// Domain filters and calendar dates follow the search API; SDK errors and cancellation retain their shared meanings.
describe("Perplexity search contract", () => {
  it("uses Perplexity exclusion syntax, calendar dates and inclusion precedence", () => {
    const excluded = perplexitySearchOptions({ query: "test", maxResults: 30, excludeDomains: ["blocked.test"],
      publishedAfter: "2026-01-02T01:00:00+08:00", publishedBefore: "2026-02-01", language: "en", region: "GB" });
    expect(excluded.options).toMatchObject({ search_domain_filter: ["-blocked.test"], max_results: 20,
      search_after_date_filter: "01/01/2026", search_before_date_filter: "02/01/2026", search_language_filter: ["en"], country: "GB" });
    expect(excluded.hints.map(hint => hint.parameter)).toEqual(["maxResults", "publishedAfter"]);
    const included = perplexitySearchOptions({ query: "test", maxResults: 2, includeDomains: ["allowed.test"], excludeDomains: ["blocked.test"] });
    expect(included.options.search_domain_filter).toEqual(["allowed.test"]);
    expect(included.hints).toMatchObject([{ code: "unsupported_parameter", parameter: "excludeDomains" }]);
  });

  it("keeps Perplexity publication and modification dates separate without inventing usage", () => {
    const result = perplexityResponse({ id: "search-1", server_time: "2026-11-02", results: [
      { url: "https://page.test/", title: "Page", snippet: "Passage", date: "2026-01-01", last_updated: "2026-02-01", rank: 1 },
      { url: "https://page.test/empty", title: "Empty", snippet: "", date: null, last_updated: null },
    ] });
    expect(result.documents[0]).toMatchObject({ content: [{ kind: "snippet", format: "text", text: "Passage" }],
      dates: [{ kind: "published", value: "2026-01-01" }, { kind: "modified", value: "2026-02-01" }] });
    expect(result.documents[0]?.details?.[0]?.data).toEqual({ rank: 1 });
    expect(result.documents[1]?.dates).toEqual([]);
    expect(result.usage).toBeUndefined();
  });

  it("normalizes Perplexity HTTP parameter failures without discarding upstream details", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => reply({ error: { message: "Too many domains", code: "invalid_domains" } }, 400)));
    const provider = perplexityWebProvider.create({ settings: { apiKey: "test" } });
    await expect(provider.search!({ query: "test", maxResults: 1 }, { signal: new AbortController().signal })).rejects.toMatchObject({
      code: "invalid_request", message: expect.stringContaining("invalid_domains"), cause: expect.objectContaining({ status: 400 }),
    });
  });

  it("propagates cancellation through the Perplexity SDK", async () => {
    const controller = new AbortController();
    let transportAborted = false;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (_input, init) => {
      controller.abort();
      transportAborted = init?.signal?.aborted === true;
      init?.signal?.throwIfAborted();
      throw new Error("Expected transport cancellation.");
    }));
    const provider = perplexityWebProvider.create({ settings: { apiKey: "test" } });
    await expect(provider.search!({ query: "test", maxResults: 1 }, { signal: controller.signal })).rejects.toBeInstanceOf(APIUserAbortError);
    expect(transportAborted).toBe(true);
  });

  it("retrieves page markdown, focused highlights, metadata, and USD cost via Perplexity Context API", async () => {
    const requests: { path: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
      requests.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body)) });
      return reply({
        request_id: "ctx-1",
        results: [{
          url: "https://page.test/article",
          markdown: "# Article\n\nBody text",
          highlights: "Focused excerpt",
          metadata: { title: "Article", author: "Author", published_date: "2026-01-01", last_modified: "2026-02-01", source_url: "https://page.test/article" },
          status: { type: "ok", status_code: 200 },
        }],
        usage: { fetched_urls: 1, cost: { currency: "usd", total_cost: 0.005 } },
      });
    }));
    const provider = perplexityWebProvider.create({ settings: { apiKey: "test", searchType: "fast" } });
    const result = await provider.fetch!({ url: "https://page.test/article", query: "Focus" }, { signal: new AbortController().signal });
    expect(requests).toEqual([{
      path: "/v1/context",
      body: { urls: ["https://page.test/article"], formats: ["markdown", "highlights"], highlights: { query: "Focus" } },
    }]);
    expect(result).toMatchObject({
      requestId: "ctx-1",
      usage: [{ name: "total", amount: 0.005, unit: "currency", currency: "USD" }],
      documents: [{
        url: "https://page.test/article", title: "Article", author: "Author",
        dates: [{ kind: "published", value: "2026-01-01" }, { kind: "modified", value: "2026-02-01" }],
        content: [
          { kind: "body", format: "markdown", text: "# Article\n\nBody text" },
          { kind: "excerpt", format: "markdown", text: "Focused excerpt" },
        ],
      }],
    });
  });

  it("maps failed Perplexity Context document statuses to WebError with source status codes", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ request_id: "ctx-2", results: [{ url: "https://page.test/missing", status: { type: "crawl_failed", status_code: 404, message: "Not found" } }], usage: { fetched_urls: 0, cost: { currency: "USD", total_cost: 0 } } }))
      .mockResolvedValueOnce(reply({ request_id: "ctx-3", results: [{ url: "https://page.test/bad", status: { type: "invalid_url", message: "Bad URL" } }], usage: { fetched_urls: 0, cost: { currency: "USD", total_cost: 0 } } })));
    const provider = perplexityWebProvider.create({ settings: { apiKey: "test" } });
    const signal = new AbortController().signal;
    await expect(provider.fetch!({ url: "https://page.test/missing" }, { signal })).rejects.toMatchObject({ code: "request_failed", sourceStatus: 404 });
    await expect(provider.fetch!({ url: "https://page.test/bad" }, { signal })).rejects.toMatchObject({ code: "invalid_request", sourceStatus: undefined });
  });
});
